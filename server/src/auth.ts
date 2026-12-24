// Sign-in: Microsoft Entra ID (Microsoft 365) single sign-on, matched to an
// employee record by Entra object id or work email. A pick-a-user login is
// available for local testing when AUTH_MODE=dev.

import crypto from 'node:crypto';
import { Router, type Request, type Response, type NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { ConfidentialClientApplication, CryptoProvider } from '@azure/msal-node';
import type { Employee } from '@prisma/client';
import { prisma } from './db.js';
import { env } from './env.js';

const COOKIE = 'elh_session';
const FLOW_COOKIE = 'elh_flow';
const SESSION_DAYS = 7;

declare module 'express-serve-static-core' {
  interface Request {
    user?: Employee;
  }
}

function setSession(res: Response, employeeId: number, hours = SESSION_DAYS * 24) {
  const token = jwt.sign({ sub: String(employeeId) }, env.sessionSecret, { expiresIn: `${hours}h` });
  res.cookie(COOKIE, token, {
    httpOnly: true, sameSite: 'lax', secure: env.isProd, maxAge: hours * 3_600_000, path: '/',
  });
}

export async function loadUser(req: Request, _res: Response, next: NextFunction) {
  const token = req.cookies?.[COOKIE];
  if (token) {
    try {
      const payload = jwt.verify(token, env.sessionSecret) as { sub: string };
      const user = await prisma.employee.findFirst({ where: { id: Number(payload.sub), active: true } });
      // The /admin account stops working as soon as ADMIN_PASSWORD is removed.
      if (user && !(user.isSystem && !env.adminPassword)) req.user = user;
    } catch { /* expired or tampered: treat as signed out */ }
  }
  next();
}

export function requireUser(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return res.status(401).json({ error: 'Not signed in' });
  next();
}

/** Blocks cross-site form posts: every state-changing API call must send X-ELH: 1. */
export function csrfGuard(req: Request, res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('x-elh') !== '1') return res.status(403).json({ error: 'Missing request header' });
  next();
}

const msal = env.entra.configured
  ? new ConfidentialClientApplication({
      auth: {
        clientId: env.entra.clientId,
        authority: `https://login.microsoftonline.com/${env.entra.tenantId}`,
        clientSecret: env.entra.clientSecret,
      },
    })
  : null;
const cryptoProvider = new CryptoProvider();

export const authRouter = Router();

authRouter.get('/api/auth/config', (_req, res) => {
  res.json({ entra: env.entra.configured, devLogin: env.devLogin, adminLogin: Boolean(env.adminPassword) });
});

authRouter.post('/api/auth/logout', (_req, res) => {
  res.clearCookie(COOKIE, { path: '/' });
  res.json({ ok: true });
});

// ----- Microsoft Entra ID -----
authRouter.get('/auth/login', async (_req, res) => {
  if (!msal) return res.status(503).send('Microsoft sign-in is not configured.');
  const { verifier, challenge } = await cryptoProvider.generatePkceCodes();
  const state = crypto.randomBytes(16).toString('hex');
  res.cookie(FLOW_COOKIE, JSON.stringify({ verifier, state }), {
    httpOnly: true, sameSite: 'lax', secure: env.isProd, maxAge: 10 * 60_000, path: '/auth',
  });
  const url = await msal.getAuthCodeUrl({
    scopes: ['openid', 'profile', 'email'],
    redirectUri: env.entra.redirectUri,
    codeChallenge: challenge,
    codeChallengeMethod: 'S256',
    state,
    prompt: 'select_account',
  });
  res.redirect(url);
});

authRouter.get('/auth/callback', async (req, res) => {
  if (!msal) return res.status(503).send('Microsoft sign-in is not configured.');
  try {
    const flow = JSON.parse(req.cookies?.[FLOW_COOKIE] ?? '{}');
    res.clearCookie(FLOW_COOKIE, { path: '/auth' });
    if (!flow.state || flow.state !== req.query.state) throw new Error('Sign-in expired. Please try again.');
    if (req.query.error) throw new Error(String(req.query.error_description ?? req.query.error));
    const result = await msal.acquireTokenByCode({
      code: String(req.query.code),
      scopes: ['openid', 'profile', 'email'],
      redirectUri: env.entra.redirectUri,
      codeVerifier: flow.verifier,
    });
    const claims = result.idTokenClaims as Record<string, string>;
    if (claims.tid && claims.tid !== env.entra.tenantId) throw new Error('This Microsoft account is not from Evertech.');
    const oid = claims.oid;
    const email = (claims.preferred_username || claims.email || result.account?.username || '').toLowerCase();
    let user = oid ? await prisma.employee.findUnique({ where: { entraOid: oid } }) : null;
    if (!user && email) {
      user = await prisma.employee.findFirst({ where: { email: { equals: email, mode: 'insensitive' } } });
      if (user && !user.entraOid && oid) user = await prisma.employee.update({ where: { id: user.id }, data: { entraOid: oid } });
    }
    if (!user || !user.active) {
      return res.redirect(`${env.appUrl}/login?error=${encodeURIComponent(`${email || 'This account'} is not set up in Leave Hub. Ask HR to add you.`)}`);
    }
    setSession(res, user.id);
    res.redirect(`${env.appUrl}/leave`);
  } catch (e) {
    res.redirect(`${env.appUrl}/login?error=${encodeURIComponent((e as Error).message)}`);
  }
});

// ----- /admin password sign-in -----
// One shared password (ADMIN_PASSWORD) signs in as a hidden system admin account.
// That account can change settings, workflow, employees, managers and roles, but is
// never listed as staff, never approves leave and cannot apply for leave itself.

const ADMIN_SESSION_HOURS = 12;
const SYSTEM_ADMIN = { code: '__ADMIN__', email: 'admin@leavehub.invalid', name: 'Leave Hub Admin' };
const MAX_FAILS = 5;
const FAIL_WINDOW_MS = 15 * 60_000;
const fails = new Map<string, { count: number; until: number }>();

function samePassword(given: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

authRouter.post('/api/auth/admin-login', async (req, res) => {
  if (!env.adminPassword) return res.status(404).json({ error: 'Admin sign-in is not enabled.' });
  const key = req.ip ?? 'unknown';
  const now = Date.now();
  const f = fails.get(key);
  if (f && f.until > now && f.count >= MAX_FAILS) {
    const mins = Math.ceil((f.until - now) / 60_000);
    return res.status(429).json({ error: `Too many attempts. Try again in ${mins} minute${mins === 1 ? '' : 's'}.` });
  }
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!password || !samePassword(password, env.adminPassword)) {
    const entry = f && f.until > now ? f : { count: 0, until: now + FAIL_WINDOW_MS };
    entry.count += 1;
    fails.set(key, entry);
    console.warn(`Failed /admin sign-in from ${key} (${entry.count}/${MAX_FAILS})`);
    await new Promise((r) => setTimeout(r, 600)); // slow down guessing
    return res.status(401).json({ error: 'Wrong password.' });
  }
  fails.delete(key);
  const admin = await prisma.employee.upsert({
    where: { code: SYSTEM_ADMIN.code },
    create: {
      ...SYSTEM_ADMIN, isSystem: true, joinDate: new Date(), roles: ['EMPLOYEE', 'ADMIN'],
    },
    update: { isSystem: true, active: true, roles: ['EMPLOYEE', 'ADMIN'] },
  });
  console.log(`/admin sign-in from ${key}`);
  setSession(res, admin.id, ADMIN_SESSION_HOURS);
  res.json({ ok: true });
});

// ----- Local testing only -----
authRouter.get('/api/auth/dev-users', async (_req, res) => {
  if (!env.devLogin) return res.status(404).end();
  const users = await prisma.employee.findMany({
    where: { active: true, isSystem: false }, orderBy: { name: 'asc' },
    select: { id: true, name: true, code: true, roles: true, designation: true },
  });
  res.json(users);
});

authRouter.post('/api/auth/dev-login', async (req, res) => {
  if (!env.devLogin) return res.status(404).end();
  const user = await prisma.employee.findFirst({ where: { id: Number(req.body?.employeeId), active: true, isSystem: false } });
  if (!user) return res.status(404).json({ error: 'No such employee' });
  setSession(res, user.id);
  res.json({ ok: true });
});
