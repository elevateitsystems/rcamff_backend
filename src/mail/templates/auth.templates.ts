import type { MailMessage } from '../mail.constants';
import { emailLayout, escapeHtml } from './layout';

export function passwordResetEmail(
  appName: string,
  to: string,
  name: string,
  link: string,
  validMinutes: number,
): MailMessage {
  const safeLink = escapeHtml(link);
  const html = emailLayout(
    appName,
    `<p>Hi ${escapeHtml(name)},</p>
<p>We received a request to reset your password. Use the button below to choose a new one.
This link can be used once and expires in ${validMinutes} minutes.</p>
<p style="margin:28px 0"><a href="${safeLink}" style="background:#14b8a6;color:#0f172a;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:700">Reset password</a></p>
<p style="font-size:13px;color:#52606d">If the button doesn't work, copy this link into your browser:<br><span style="word-break:break-all">${safeLink}</span></p>
<p style="font-size:13px;color:#52606d">If you didn't ask for this, you can ignore this email — your password won't change.</p>`,
  );
  const text = `Hi ${name},

We received a request to reset your password. Open this link to choose a new one (valid for ${validMinutes} minutes, single use):

${link}

If you didn't ask for this, you can ignore this email.`;
  return { to, subject: `Reset your ${appName} password`, html, text };
}

export function passwordChangedEmail(
  appName: string,
  to: string,
  name: string,
  supportUrl: string,
): MailMessage {
  const html = emailLayout(
    appName,
    `<p>Hi ${escapeHtml(name)},</p>
<p>The password for your ${escapeHtml(appName)} account was just changed, and you were signed out on your other devices.</p>
<p>If this wasn't you, reset your password straight away and <a href="${escapeHtml(supportUrl)}">contact support</a>.</p>`,
  );
  const text = `Hi ${name},

The password for your ${appName} account was just changed, and you were signed out on your other devices.

If this wasn't you, reset your password straight away and contact support: ${supportUrl}`;
  return { to, subject: `Your ${appName} password was changed`, html, text };
}

/** Sent when an admin account is created for someone: they choose their own password. */
export function accountSetupEmail(
  appName: string,
  to: string,
  name: string,
  link: string,
  validHours: number,
): MailMessage {
  const safeLink = escapeHtml(link);
  const html = emailLayout(
    appName,
    `<p>Hi ${escapeHtml(name)},</p>
<p>An administrator account has been created for you on ${escapeHtml(appName)}. Use the button below to choose your password.
This link can be used once and expires in ${validHours} hours.</p>
<p style="margin:28px 0"><a href="${safeLink}" style="background:#14b8a6;color:#0f172a;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:700">Set your password</a></p>
<p style="font-size:13px;color:#52606d">If the button doesn't work, copy this link into your browser:<br><span style="word-break:break-all">${safeLink}</span></p>
<p style="font-size:13px;color:#52606d">If you weren't expecting this, you can ignore this email.</p>`,
  );
  const text = `Hi ${name},

An administrator account has been created for you on ${appName}. Open this link to choose your password (valid for ${validHours} hours, single use):

${link}

If you weren't expecting this, you can ignore this email.`;
  return { to, subject: `Set up your ${appName} account`, html, text };
}
