'use client';

import React, { useState } from 'react';
import { CsvUpload, ParsedCsvData } from '../../components/csvUpload';
import { CsvPreviewTable } from '../../components/csvPreviewTable';
import {
  CsvImportResults,
  ImportResultData,
} from '../../components/csvImportResult';
import { Header } from '../../components/header';
import { ChevronRight, XCircle } from 'lucide-react';
import { toast } from 'sonner';

enum Step {
  Upload = 1,
  Preview = 2,
  Result = 3,
}

export default function ImportPage() {
  const [currentStep, setCurrentStep] = useState<Step>(Step.Upload);
  const [csvData, setCsvData] = useState<ParsedCsvData | null>(null);
  const [importResult, setImportResult] = useState<ImportResultData | null>(
    null
  );
  const [isRetrying, setIsRetrying] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  const handleUploadSuccess = (data: ParsedCsvData) => {
    setCsvData(data);
    setCurrentStep(Step.Preview);
  };

  const handleConfirmImport = async () => {
    if (!csvData || isImporting) return;

    setIsImporting(true);
    setImportError(null);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 90000);

    try {
      const apiUrl =
        process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';

      const res = await fetch(`${apiUrl}/api/csv/import`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          headers: csvData.headers,
          rows: csvData.rows,
        }),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!res.ok) {
        if (res.status === 429) {
          throw new Error(
            'Too many requests — please wait a moment and try again.'
          );
        } else if (res.status >= 500) {
          throw new Error(
            'Server error occurred while processing the request.'
          );
        } else {
          const errorData = await res.json().catch(() => ({}));
          throw new Error(errorData.error || 'Import failed.');
        }
      }

      const json = await res.json();

      setImportResult({
        success: json.success || [],
        skipped: json.skipped || [],
        failed: json.failed || [],
        totalProcessed: json.totalProcessed || 0,
      });

      toast.success('Import completed successfully!');
      setCurrentStep(Step.Result);
    } catch (err: any) {
      let errorMsg = err.message || 'Failed to import data.';

      if (err.name === 'AbortError') {
        errorMsg =
          'This is taking longer than expected. The AI service may be busy.';
      } else if (
        err.message === 'Failed to fetch' ||
        err.message.includes('fetch')
      ) {
        errorMsg =
          'Unable to connect to the server. Please check your connection.';
      }

      setImportError(errorMsg);
      toast.error(errorMsg);
    } finally {
      clearTimeout(timeoutId);
      setIsImporting(false);
    }
  };

  const handleRetryFailedRows = async (
    failedRows: Record<string, string>[]
  ) => {
    if (!csvData) return;

    setIsRetrying(true);
    setImportError(null);

    const apiUrl =
      process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';

    try {
      const res = await fetch(`${apiUrl}/api/csv/import/retry`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          headers: csvData.headers,
          rows: failedRows,
        }),
      });

      if (!res.ok) {
        if (res.status === 429) {
          throw new Error(
            'Too many requests — please wait a moment and try again.'
          );
        } else if (res.status >= 500) {
          throw new Error(
            'Server error occurred while retrying. Please try again.'
          );
        } else {
          const errorData = await res.json().catch(() => ({}));
          throw new Error(errorData.error || 'Retry failed.');
        }
      }

      const json = await res.json();

      toast.success(
        `Retry complete! ${json.success?.length || 0} successfully imported.`
      );

      setImportResult((prev) => {
        if (!prev) return prev;

        return {
          ...prev,
          success: [...prev.success, ...(json.success || [])],
          skipped: [...prev.skipped, ...(json.skipped || [])],
          failed: json.failed || [],
        };
      });
    } catch (err: any) {
      const errorMsg = err.message || 'Retry failed.';
      setImportError(errorMsg);
      toast.error(errorMsg);
    } finally {
      setIsRetrying(false);
    }
  };

  const resetFlow = () => {
    setCsvData(null);
    setImportResult(null);
    setCurrentStep(Step.Upload);
    setImportError(null);
  };

  return (
    <div className="min-h-screen bg-transparent">
      <Header />

      <main className="mx-auto w-full max-w-5xl px-4 py-10">
        {/* Heading */}
        <div className="mb-10 text-center">
          <h1 className="text-4xl font-bold tracking-tight text-slate-900 dark:text-white">
            Import Leads
          </h1>

          <p className="mx-auto mt-3 max-w-2xl text-slate-600 dark:text-slate-400">
            Upload your CSV file, review the detected data, and securely import
            your leads into the CRM.
          </p>
        </div>

        {/* Stepper */}
        <div className="mb-8 flex items-center justify-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-sm font-medium shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div
            className={`flex items-center gap-2 ${
              currentStep >= Step.Upload
                ? 'text-indigo-600 dark:text-indigo-400'
                : 'text-slate-400'
            }`}
          >
            <div
              className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold ${
                currentStep >= Step.Upload
                  ? 'bg-indigo-100 dark:bg-indigo-900/40'
                  : 'bg-slate-100 dark:bg-slate-800'
              }`}
            >
              1
            </div>
            Upload
          </div>

          <ChevronRight className="h-4 w-4 text-slate-400" />

          <div
            className={`flex items-center gap-2 ${
              currentStep >= Step.Preview
                ? 'text-indigo-600 dark:text-indigo-400'
                : 'text-slate-400'
            }`}
          >
            <div
              className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold ${
                currentStep >= Step.Preview
                  ? 'bg-indigo-100 dark:bg-indigo-900/40'
                  : 'bg-slate-100 dark:bg-slate-800'
              }`}
            >
              2
            </div>
            Preview
          </div>

          <ChevronRight className="h-4 w-4 text-slate-400" />

          <div
            className={`flex items-center gap-2 ${
              currentStep >= Step.Result
                ? 'text-indigo-600 dark:text-indigo-400'
                : 'text-slate-400'
            }`}
          >
            <div
              className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold ${
                currentStep >= Step.Result
                  ? 'bg-indigo-100 dark:bg-indigo-900/40'
                  : 'bg-slate-100 dark:bg-slate-800'
              }`}
            >
              3
            </div>
            Results
          </div>
        </div>

        {/* Error */}
        {importError && (
          <div className="mb-8 flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 shadow-sm dark:border-red-800 dark:bg-red-950/30">
            <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600 dark:text-red-400" />

            <div>
              <p className="font-semibold text-red-800 dark:text-red-200">
                Import Error
              </p>

              <p className="mt-1 text-sm text-red-700 dark:text-red-300">
                {importError}
              </p>
            </div>
          </div>
        )}

        {/* Content */}
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          {currentStep === Step.Upload && (
            <CsvUpload onUploadSuccess={handleUploadSuccess} />
          )}

          {currentStep === Step.Preview && csvData && (
            <CsvPreviewTable
              data={csvData}
              onConfirm={handleConfirmImport}
              onCancel={resetFlow}
              isImporting={isImporting}
            />
          )}

          {currentStep === Step.Result && importResult && (
            <CsvImportResults
              result={importResult}
              onReset={resetFlow}
              onRetry={handleRetryFailedRows}
              isRetrying={isRetrying}
            />
          )}
        </div>
      </main>
    </div>
  );
}