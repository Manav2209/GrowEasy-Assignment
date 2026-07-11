
export function createConcurrencyLimiter(maxConcurrent: number) {
    let active = 0;
    const queue: Array<() => void> = [];
  
    return async function limit<T>(fn: () => Promise<T>): Promise<T> {
      // If at capacity, wait until a slot opens
        if (active >= maxConcurrent) {
            await new Promise<void>((resolve) => queue.push(resolve));
        }
  
        active++;
        try {
            return await fn();
        } finally {
            active--;
            // Unblock the next queued task, if any
            const next = queue.shift();
            if (next) next();
        }
    };
}

export async function withRetry<T>(
    fn: () => Promise<T>,
    maxRetries = 2,
    baseDelayMs = 1000,
): Promise<T> {
    let lastError: Error = new Error('Unknown error');

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
        try {
            return await fn();
        } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));

        if (attempt < maxRetries) {
            const delay = baseDelayMs * Math.pow(2, attempt);
            console.warn(
                `[AI] Batch attempt ${attempt + 1} failed — retrying in ${delay}ms. Error: ${lastError.message}`,
            );
            await new Promise((resolve) => setTimeout(resolve, delay));
        }
    }
    }

    throw lastError;
}