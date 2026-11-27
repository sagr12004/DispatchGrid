import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { httpConfig } from '../config/auth.ts';
import { accountRouter } from './routes/account.ts';
import { adminRouter } from './routes/admin.ts';
import { authRouter } from './routes/auth.ts';
import { catalogRouter } from './routes/catalog.ts';
import { jobsRouter } from './routes/jobs.ts';
import { technicianRouter } from './routes/technician.ts';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.ts';

/**
 * Built as a function rather than a module-level app so tests can create an instance
 * without opening a port.
 */
export function createApp(): Express {
  const app = express();

  // Trusts the loopback proxy only, so a forwarded-for header cannot be spoofed remotely.
  app.set('trust proxy', 'loopback');
  app.disable('x-powered-by');

  app.use(helmet());

  // Only the local web app may call this API, and it must be allowed to send the
  // refresh cookie. A wildcard origin cannot be used together with credentials.
  app.use(cors({ origin: httpConfig.webOrigin, credentials: true }));

  // A request body here is small; the cap stops a huge payload from exhausting memory.
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', routingMode: httpConfig.routingMode });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/account', accountRouter);
  app.use('/api/catalog', catalogRouter);
  app.use('/api/jobs', jobsRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/technician', technicianRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
