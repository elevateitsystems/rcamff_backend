import type { MailMessage } from '../mail.constants';
import { emailLayout, escapeHtml } from './layout';

export interface ReceiptInfo {
  receipt: string;
  item: string;
  amountAud: number;
  date: Date;
  detail: string;
}

const aud = (n: number) =>
  `AUD $${n.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (d: Date) =>
  d.toLocaleDateString('en-AU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Australia/Sydney',
  });

function table(rows: Array<[string, string]>) {
  return `<table style="width:100%;border-collapse:collapse;margin:16px 0">${rows
    .map(
      ([k, v]) =>
        `<tr><td style="padding:8px 0;color:#52606d;border-bottom:1px solid #e4e7eb">${escapeHtml(k)}</td><td style="padding:8px 0;text-align:right;font-weight:600;border-bottom:1px solid #e4e7eb">${escapeHtml(v)}</td></tr>`,
    )
    .join('')}</table>`;
}

export function receiptEmail(
  appName: string,
  to: string,
  name: string,
  r: ReceiptInfo,
  billingUrl: string,
): MailMessage {
  const rows: Array<[string, string]> = [
    ['Receipt', r.receipt],
    ['Item', r.item],
    ['Amount paid', aud(r.amountAud)],
    ['Date', day(r.date)],
  ];
  const html = emailLayout(
    appName,
    `<p>Hi ${escapeHtml(name)},</p>
<p>Thank you for your purchase. ${escapeHtml(r.detail)}</p>
${table(rows)}
<p><a href="${escapeHtml(billingUrl)}">View your billing history</a></p>`,
  );
  const text = `Hi ${name},

Thank you for your purchase. ${r.detail}

${rows.map(([k, v]) => `${k}: ${v}`).join('\n')}

Billing history: ${billingUrl}`;
  return { to, subject: `${appName} receipt ${r.receipt}`, html, text };
}

export function refundEmail(
  appName: string,
  to: string,
  name: string,
  r: ReceiptInfo,
  billingUrl: string,
): MailMessage {
  const rows: Array<[string, string]> = [
    ['Receipt', r.receipt],
    ['Item', r.item],
    ['Amount refunded', aud(r.amountAud)],
    ['Date', day(r.date)],
  ];
  const html = emailLayout(
    appName,
    `<p>Hi ${escapeHtml(name)},</p>
<p>Your refund has been processed. ${escapeHtml(r.detail)} Refunds usually reach your card within 5–10 business days.</p>
${table(rows)}
<p><a href="${escapeHtml(billingUrl)}">View your billing history</a></p>`,
  );
  const text = `Hi ${name},

Your refund has been processed. ${r.detail} Refunds usually reach your card within 5–10 business days.

${rows.map(([k, v]) => `${k}: ${v}`).join('\n')}

Billing history: ${billingUrl}`;
  return { to, subject: `${appName} refund for ${r.receipt}`, html, text };
}

export function inviteEmail(
  appName: string,
  to: string,
  buddyName: string,
  fromName: string,
  code: string,
  signupUrl: string,
): MailMessage {
  const html = emailLayout(
    appName,
    `<p>Hi ${escapeHtml(buddyName)},</p>
<p>${escapeHtml(fromName)} invited you to practise radiographic report writing together on ${escapeHtml(appName)}.</p>
<p>Use their Study Buddy code when you sign up: <strong>${escapeHtml(code)}</strong></p>
<p style="margin:28px 0"><a href="${escapeHtml(signupUrl)}" style="background:#14b8a6;color:#0f172a;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:700">Create your free account</a></p>
<p style="font-size:13px;color:#52606d">You received this because ${escapeHtml(fromName)} entered your email address. If you weren't expecting it, you can ignore this email.</p>`,
  );
  const text = `Hi ${buddyName},

${fromName} invited you to practise radiographic report writing together on ${appName}.
Use their Study Buddy code when you sign up: ${code}

Create your free account: ${signupUrl}`;
  return { to, subject: `${fromName} invited you to ${appName}`, html, text };
}

export const receiptNumber = (n: number) => `WXR-${String(n).padStart(6, '0')}`;
