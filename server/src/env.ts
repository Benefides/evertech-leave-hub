import 'dotenv/config';

const isProd = process.env.NODE_ENV === 'production';

function req(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (v == null || v === '') throw new Error(`Missing environment variable ${name}`);
  return v;
}

/** A whole number above 0; anything else (e.g. "10 MB") falls back, with a warning. */
function positiveInt(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const n = Number(raw);
  if (Number.isInteger(n) && n > 0) return n;
  console.warn(`${name}="${raw}" is not a whole number above 0; using ${fallback}.`);
  return fallback;
}

/** The variable's value, trimmed; a blank value counts as not set. */
function opt(name: string): string | undefined {
  return process.env[name]?.trim() || undefined;
}

const appUrl = (opt('APP_URL') ?? 'http://localhost:5173').replace(/\/$/, '');

const entraConfigured = Boolean(
  process.env.ENTRA_TENANT_ID && process.env.ENTRA_CLIENT_ID && process.env.ENTRA_CLIENT_SECRET,
);

export const env = {
  isProd,
  port: Number(process.env.PORT ?? 4000),
  appUrl,
  sessionSecret: req('SESSION_SECRET', isProd ? undefined : 'dev-only-secret-change-me'),
  uploadDir: process.env.UPLOAD_DIR ?? 'uploads',
  maxUploadMb: positiveInt('MAX_UPLOAD_MB', 10),
  entra: {
    configured: entraConfigured,
    tenantId: process.env.ENTRA_TENANT_ID ?? '',
    clientId: process.env.ENTRA_CLIENT_ID ?? '',
    clientSecret: process.env.ENTRA_CLIENT_SECRET ?? '',
    // Blank or missing: the app's own address + /auth/callback.
    redirectUri: opt('ENTRA_REDIRECT_URI') ?? (isProd ? `${appUrl}/auth/callback` : 'http://localhost:4000/auth/callback'),
  },
  /** Pick-a-user login for local testing. Never on in production unless forced. */
  devLogin:
    process.env.AUTH_MODE === 'dev' && (!isProd || process.env.ALLOW_DEV_LOGIN === 'true'),
  smtp: {
    host: process.env.SMTP_HOST ?? '',
    port: Number(process.env.SMTP_PORT ?? 587),
    user: process.env.SMTP_USER ?? '',
    pass: process.env.SMTP_PASS ?? '',
    from: process.env.MAIL_FROM ?? 'Leave Hub <leave@evertechme.com>',
  },
};
