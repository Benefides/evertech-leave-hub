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
  // Also drops quotes pasted around the value, e.g. "abc" -> abc.
  const v = process.env[name]?.trim().replace(/^(['"])(.*)\1$/s, '$2').trim();
  return v || undefined;
}

const appUrl = (opt('APP_URL') ?? 'http://localhost:5173').replace(/\/$/, '');

const entraTenantId = opt('ENTRA_TENANT_ID') ?? '';
const entraClientId = opt('ENTRA_CLIENT_ID') ?? '';
const entraClientSecret = opt('ENTRA_CLIENT_SECRET') ?? '';
const entraConfigured = Boolean(entraTenantId && entraClientId && entraClientSecret);

// Common mix-up in Azure: copying the secret's "Secret ID" (a GUID) instead of its "Value".
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
if (entraClientSecret && GUID.test(entraClientSecret)) {
  console.warn('ENTRA_CLIENT_SECRET looks like the Secret ID, not the secret Value. Copy the Value column in Azure.');
} else if (entraClientSecret && entraClientSecret === entraClientId) {
  console.warn('ENTRA_CLIENT_SECRET is the same as ENTRA_CLIENT_ID. Paste the secret Value instead.');
}

// /admin password sign-in. Off unless ADMIN_PASSWORD is set; in production it must be 12+ characters.
const adminPasswordRaw = opt('ADMIN_PASSWORD');
const adminPassword = adminPasswordRaw && (!isProd || adminPasswordRaw.length >= 12) ? adminPasswordRaw : '';
if (adminPasswordRaw && !adminPassword) {
  console.warn('ADMIN_PASSWORD is shorter than 12 characters, so the /admin password sign-in is off.');
}

export const env = {
  isProd,
  port: Number(process.env.PORT ?? 4000),
  appUrl,
  sessionSecret: req('SESSION_SECRET', isProd ? undefined : 'dev-only-secret-change-me'),
  uploadDir: process.env.UPLOAD_DIR ?? 'uploads',
  maxUploadMb: positiveInt('MAX_UPLOAD_MB', 10),
  entra: {
    configured: entraConfigured,
    tenantId: entraTenantId,
    clientId: entraClientId,
    clientSecret: entraClientSecret,
    // Blank or missing: the app's own address + /auth/callback.
    redirectUri: opt('ENTRA_REDIRECT_URI') ?? (isProd ? `${appUrl}/auth/callback` : 'http://localhost:4000/auth/callback'),
  },
  adminPassword,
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
