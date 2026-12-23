// Email notifications. With no SMTP settings, messages are written to the log.

import nodemailer from 'nodemailer';
import { env } from './env.js';

const transport = env.smtp.host
  ? nodemailer.createTransport({
      host: env.smtp.host,
      port: env.smtp.port,
      secure: env.smtp.port === 465,
      auth: env.smtp.user ? { user: env.smtp.user, pass: env.smtp.pass } : undefined,
    })
  : null;

export const outbox: Array<{ to: string[]; subject: string; text: string }> = [];

export async function sendMail(to: string[], subject: string, lines: string[]) {
  const recipients = [...new Set(to.filter(Boolean))];
  if (!recipients.length) return;
  const text = lines.join('\n');
  const html = `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#1c2a22">${lines
    .map((l) => (l.startsWith('http') ? `<p><a href="${l}">${l}</a></p>` : `<p>${escapeHtml(l)}</p>`))
    .join('')}</div>`;
  outbox.push({ to: recipients, subject, text });
  if (outbox.length > 200) outbox.shift();
  if (!transport) {
    console.log(`[mail] to=${recipients.join(',')} subject="${subject}"`);
    return;
  }
  try {
    await transport.sendMail({ from: env.smtp.from, to: recipients, subject, text, html });
  } catch (e) {
    console.error('[mail] failed:', (e as Error).message);
  }
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}
