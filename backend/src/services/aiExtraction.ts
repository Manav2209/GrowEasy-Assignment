import { GoogleGenAI } from '@google/genai';
import { env } from '../utils/env';
import { createConcurrencyLimiter, withRetry } from '../utils/concurrency';
import {
    CrmRecordSchema,
    SkippedRecordSchema,
    AiResponseEnvelopeSchema,
    type CrmRecord,
    type SkippedRecord,
    type ExtractionResult,
} from '../types/crm';
import { AppError } from '../types/errors';
import { SYSTEM_PROMPT } from '../utils/prompt';

// ── Helpers ───────────────────────────────────────────────────────────────────

function hasValidContactInfo(rawRow: Record<string, string>): boolean {
    const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
    // Matches a sequence of 7-15 digits, optionally separated by spaces, dashes, or plus
    const phoneRegex = /(?:\+?(?:\d[\s-]*){7,15})/;

    for (const val of Object.values(rawRow)) {
        if (!val) continue;
        if (emailRegex.test(val)) return true;
        if (phoneRegex.test(val)) return true;
    }
    return false;
}

// ── Constants ─────────────────────────────────────────────────────────────────
const MODEL = process.env.GEMINI_MODEL ?? 'gemini-2.5-flash';
const MAX_RETRIES = 2;
const RETRY_BASE_DELAY_MS = 1000;

// ── Lazy Gemini client (created on first use) ─────────────────────────────────

let _client: GoogleGenAI | null = null;

function getClient(): GoogleGenAI {
    if (_client) return _client;

    if (!env.GEMINI_API_KEY) {
        throw new AppError(
        'GEMINI_API_KEY is not set. Add it to your .env file to use AI extraction.',
        503,
        );
    }

    _client = new GoogleGenAI({
        apiKey: env.GEMINI_API_KEY,
    });

    return _client;
}



function buildUserMessage(
  headers: string[],
  rows: Record<string, string>[],
): string {
  return `CSV Headers: ${JSON.stringify(headers)}

Rows to extract (${rows.length} total):
${JSON.stringify(rows, null, 2)}`;
}

// ── Batch processor ───────────────────────────────────────────────────────────

/**
 * Sends a single batch of rows to the AI and returns extracted records.
 * Validates each record with Zod — invalid records are moved to skipped.
 */
async function processBatch(
  client: GoogleGenAI,
  headers: string[],
  rows: Record<string, string>[],
  batchIndex: number,
  stats: { correctedCount: number },
): Promise<ExtractionResult> {
  let rawText = '';
  try {
    rawText = await withRetry(
      async () => {
        const response = await client.models.generateContent({
          model: MODEL,
          contents: buildUserMessage(headers, rows),
          config: {
            systemInstruction: SYSTEM_PROMPT,
            temperature: 0.1, // Low temperature for deterministic extraction
            maxOutputTokens: 4000, // Prevent response cutoff
          },
        });

        const contentText = response.text;
        if (!contentText) {
          throw new Error('Empty response from AI model');
        }

        let cleanText = contentText.trim();
        if (cleanText.startsWith('```')) {
          cleanText = cleanText.replace(/^```(?:json)?\n/, '').replace(/\n```$/, '');
        }

        return cleanText;
      },
      MAX_RETRIES,
      RETRY_BASE_DELAY_MS,
    );
  } catch (err: any) {
    console.error(`[AI] Batch ${batchIndex}: Failed after retries: ${err.message}`);
    return {
      success: [],
      skipped: [],
      failed: rows.map((rawRow) => ({
        row: rawRow,
        error: err.message || 'AI request failed after retries',
      })),
    };
  }

  // ── Parse envelope ────────────────────────────────────────────────────────
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    console.error(`[AI] Batch ${batchIndex}: Failed to parse JSON response`);
    console.error('Raw response was:', rawText);
    // Treat entire batch as skipped
    return {
      success: [],
      skipped: rows.map((rawRow) => ({
        skipped: true as const,
        reason: 'ai_response_parse_failed',
        rawRow,
      })),
      failed: [],
    };
  }

  const envelope = AiResponseEnvelopeSchema.safeParse(parsed);
  if (!envelope.success) {
    console.error(
      `[AI] Batch ${batchIndex}: Response envelope validation failed`,
      envelope.error.flatten(),
    );
    return {
      success: [],
      skipped: rows.map((rawRow) => ({
        skipped: true as const,
        reason: 'ai_response_envelope_invalid',
        rawRow,
      })),
      failed: [],
    };
  }

  // ── Classify each record ──────────────────────────────────────────────────
  const success: CrmRecord[] = [];
  const skipped: SkippedRecord[] = [];

  for (let i = 0; i < envelope.data.records.length; i++) {
    const record = envelope.data.records[i];
    const rawRow = rows[i] ?? {};
    const hasContact = hasValidContactInfo(rawRow);

    // Check if it's a skip object
    const skipParsed = SkippedRecordSchema.safeParse(record);
    if (skipParsed.success) {
      if (hasContact) {
        console.warn(
          `[AI] Batch ${batchIndex}, record ${i}: AI skipped a row with valid contact info. Reason given: "${skipParsed.data.reason}".`,
          rawRow,
        );
      }
      skipped.push(skipParsed.data);
      continue;
    }

    // Try to validate as a CRM record
    const crmParsed = CrmRecordSchema.safeParse(record);
    if (crmParsed.success) {
      if (!hasContact) {
        // Safety net triggered!
        skipped.push({
          skipped: true,
          reason: 'missing_contact_info_corrected',
          rawRow,
        });
        stats.correctedCount++;
      } else {
        success.push(crmParsed.data);
      }
    } else {
      console.warn(
        `[AI] Batch ${batchIndex}, record ${i}: Zod validation failed — moving to skipped`,
        crmParsed.error.flatten().fieldErrors,
      );
      skipped.push({
        skipped: true,
        reason: `validation_failed: ${JSON.stringify(crmParsed.error.flatten().fieldErrors)}`,
        rawRow,
      });
    }
  }

  return { success, skipped, failed: [] };
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Extracts CRM records from arbitrary CSV rows using the AI model.
 *
 * - Splits rows into batches of BATCH_SIZE (default 20, configurable via env)
 * - Runs at most MAX_CONCURRENCY (default 3) batches concurrently
 * - Retries each batch up to MAX_RETRIES times on transient failures
 * - Validates each record with Zod; validation failures go to skipped
 *
 * @param rows - Parsed CSV rows as key-value objects (from csvParser.service)
 * @param headers - The original CSV header row
 * @returns - { success: CrmRecord[], skipped: SkippedRecord[] }
 */
export async function extractCrmRecords(
  rows: Record<string, string>[],
  headers: string[],
): Promise<ExtractionResult> {
  if (rows.length === 0) {
    return { success: [], skipped: [], failed: [] };
  }

  const client = getClient();
  const batchSize = env.BATCH_SIZE;
  const maxConcurrency = env.MAX_CONCURRENCY;

  // ── Chunk rows into batches ───────────────────────────────────────────────
  const batches: Array<Record<string, string>[]> = [];
  for (let i = 0; i < rows.length; i += batchSize) {
    batches.push(rows.slice(i, i + batchSize));
  }

  console.log(
    `[AI] Extracting ${rows.length} rows in ${batches.length} batch(es) ` +
      `(size=${batchSize}, concurrency=${maxConcurrency})`,
  );

  // ── Run batches with limited concurrency ──────────────────────────────────
  const limit = createConcurrencyLimiter(maxConcurrency);
  const stats = { correctedCount: 0 };

  const batchResults = await Promise.all(
    batches.map((batch, idx) =>
      limit(() => {
        console.log(
          `[AI] Starting batch ${idx + 1}/${batches.length} (${batch.length} rows)`,
        );
        return processBatch(client, headers, batch, idx + 1, stats);
      }),
    ),
  );

  // ── Aggregate across all batches ──────────────────────────────────────────
  const result: ExtractionResult = { success: [], skipped: [], failed: [] };

  for (const batchResult of batchResults) {
    result.success.push(...batchResult.success);
    result.skipped.push(...batchResult.skipped);
    result.failed.push(...batchResult.failed);
  }

  console.log(
    `[AI] Extraction complete — ${result.success.length} extracted, ${result.skipped.length} skipped, ${result.failed.length} failed`,
  );
  console.log(`[AI] AI safety check: ${stats.correctedCount} records reclassified from success->skipped`);

  return result;
}