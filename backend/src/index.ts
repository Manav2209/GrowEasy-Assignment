import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { errorHandler } from './middleware/errorHandler';
import { requestLogger } from './middleware/requestLogger';
import { apiRouter } from './routes';
import { env } from './utils/env';

const PORT = env.PORT;
const app= express();

// ── Core middleware ──────────────────────────────────────────────────────────
app.use(helmet());
app.use(
  cors({
    origin: env.CORS_ORIGIN,
    credentials: true,
  }),
);
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(requestLogger);

// ── Routes ───────────────────────────────────────────────────────────────────
app.use('/api', apiRouter);

// ── Error handling (must be last) ────────────────────────────────────────────
app.use(errorHandler);

app.listen(PORT , () => {
    console.log(`🚀 Server running in ${env.NODE_ENV} mode on port ${PORT}`);

})