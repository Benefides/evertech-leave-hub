import 'dotenv/config';

const isProd = process.env.NODE_ENV === 'production';

function req(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (v == null || v === '') throw new Error(`Missing environment variable ${name}`);
  return v;
}

const entraConfigured = Boolean(
  process.env.ENTRA_TENANT_ID && process.env.ENTRA_CLIENT_ID && process.env.ENTRA_CLIENT_SECRET,
);

export const env = {
  isProd,
  port: Number(process.env.PORT ?? 4000),
  appUrl: (process.env.APP_URL ?? 'http://localhost:5173').replace(/\/$/, ''),
  sessionSecret: req('SESSION_SECRET', isProd ? undefined : 'dev-only-secret-change-me'),
  uploadDir: process.env.UPLOAD_DIR ?? 'uploads',
  maxUploadMb: Number(process.env.MAX_UPLOAD_MB ?? 10),
  entra: {
    configured: entraConfigured,
    tenantId: process.env.ENTRA_TENANT_ID ?? '',
    clientId: process.env.ENTRA_CLIENT_ID ?? '',
    clientSecret: process.env.ENTRA_CLIENT_SECRET ?? '',
    redirectUri: process.env.ENTRA_REDIRECT_URI ?? 'http://localhost:4000/auth/callback',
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
