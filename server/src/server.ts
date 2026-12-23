import 'express-async-errors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import { ZodError } from 'zod';
import { Prisma } from '@prisma/client';
import { env } from './env.js';
import { authRouter, csrfGuard, loadUser, requireUser } from './auth.js';
import { requestsRouter } from './routes/requests.js';
import { adminRouter } from './routes/admin.js';
import { outbox } from './notify.js';

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use(loadUser);
app.use((_req, res, next) => {
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});

app.get('/api/health', (_req, res) => res.json({ ok: true }));
app.use('/api', csrfGuard);
app.use(authRouter);
app.use('/api', requireUser);
app.use(requestsRouter);
app.use(adminRouter);

if (env.devLogin) {
  // Lets local testing see the emails that would have been sent.
  app.get('/api/dev/outbox', (_req, res) => res.json(outbox));
}

app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

// Serve the built React app (client/dist) when present.
const here = path.dirname(fileURLToPath(import.meta.url));
const clientDist = path.resolve(here, '../../client/dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist, { index: false, maxAge: '1h' }));
  app.get('*', (_req, res) => res.sendFile(path.join(clientDist, 'index.html')));
}

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof ZodError) {
    return res.status(400).json({ error: err.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ') });
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') return res.status(409).json({ error: `Already exists: ${(err.meta?.target as string[] | undefined)?.join(', ') ?? 'duplicate value'}` });
    if (err.code === 'P2025') return res.status(404).json({ error: 'Not found' });
  }
  const e = err as { status?: number; message?: string; code?: string };
  if (e.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: `Files must be under ${env.maxUploadMb} MB.` });
  if (e.status && e.status < 500) return res.status(e.status).json({ error: e.message });
  if (e.message?.startsWith('Invalid date')) return res.status(400).json({ error: e.message });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

app.listen(env.port, () => {
  console.log(`Leave Hub API on http://localhost:${env.port} (Microsoft sign-in: ${env.entra.configured ? 'on' : 'off'}, dev login: ${env.devLogin ? 'on' : 'off'})`);
});
