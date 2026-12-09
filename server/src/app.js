import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import { env } from './config/env.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';
import authRoutes from './routes/auth.js';
import userRoutes from './routes/users.js';
import { categoryRouter, referenceRouter } from './routes/catalog.js';
import publicCatalogRoutes from './routes/publicCatalog.js';
import equipmentRoutes from './routes/equipment.js';
import requestRoutes from './routes/requests.js';
import transactionRoutes from './routes/transactions.js';
import returnRoutes from './routes/returns.js';
import photoRoutes from './routes/photos.js';
import notificationRoutes from './routes/notifications.js';
import dashboardRoutes from './routes/dashboard.js';
import reportRoutes from './routes/reports.js';
import auditRoutes from './routes/auditLogs.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use((_req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin' });
    next();
  });
  app.use(cors({ origin: env.clientOrigins, credentials: false }));
  app.use(express.json({ limit: '1mb' }));

  // Only equipment catalogue images are public. Borrower documentation photos are served by /api/photos (authenticated).
  const staticOpts = { index: false, fallthrough: true, maxAge: '1h',
    setHeaders: (res) => res.set('Cross-Origin-Resource-Policy', 'cross-origin') };
  app.use('/uploads/equipment', express.static(path.join(env.uploadDir, 'equipment'), staticOpts));
  app.use('/uploads/samples', express.static(path.join(env.uploadDir, 'samples'), staticOpts));

  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
  app.use('/api/auth', authRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api', referenceRouter); // /api/colleges, /api/colleges/:id/programs, /api/programs
  app.use('/api/public', publicCatalogRoutes);
  app.use('/api/categories', categoryRouter);
  app.use('/api/equipment', equipmentRoutes);
  app.use('/api/requests', requestRoutes);
  app.use('/api/transactions', transactionRoutes);
  app.use('/api/returns', returnRoutes);
  app.use('/api/photos', photoRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/reports', reportRoutes);
  app.use('/api/audit-logs', auditRoutes);

  // Optional single-server deployment: serve the built React app when client/dist exists.
  const dist = path.join(env.repoRoot, 'client', 'dist');
  if (fs.existsSync(path.join(dist, 'index.html'))) {
    app.use(express.static(dist));
    app.get(/^\/(?!api\/|uploads\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
