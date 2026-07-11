import 'dotenv/config';

interface EnvConfig {
  PORT: number;
  NODE_ENV: 'development' | 'production' | 'test';
  
  GEMINI_API_KEY: string | undefined;
  /** Number of CSV rows per AI batch request (default: 20). */
  BATCH_SIZE: number;
  /** Maximum number of concurrent AI batch requests (default: 3). */
  MAX_CONCURRENCY: number;
  
  CORS_ORIGIN: string;
}


export const env: EnvConfig = {
  PORT: parseInt(process.env.PORT ?? '5000', 10),
  NODE_ENV: (process.env.NODE_ENV ?? 'development') as EnvConfig['NODE_ENV'],
  GEMINI_API_KEY: process.env.OPENROUTER_API_KEY,
  BATCH_SIZE: parseInt(process.env.BATCH_SIZE ?? '20', 10),
  MAX_CONCURRENCY: parseInt(process.env.MAX_CONCURRENCY ?? '3', 10),
  CORS_ORIGIN: process.env.CORS_ORIGIN ?? 'http://localhost:3000',
};
