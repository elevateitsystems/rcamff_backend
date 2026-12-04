/** Escape any user-supplied value before it goes into email HTML. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Minimal, inline-styled email shell. `bodyHtml` must already be escaped/trusted.
 */
export function emailLayout(appName: string, bodyHtml: string): string {
  const name = escapeHtml(appName);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${name}</title></head>
<body style="margin:0;padding:24px;background:#f4f6f8;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1f2933">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:8px;padding:32px">
    <p style="margin:0 0 24px;font-weight:700;font-size:18px">${name}</p>
    ${bodyHtml}
    <p style="margin:32px 0 0;font-size:12px;color:#7b8794">This is an automated message from ${name}. Please do not reply.</p>
  </div>
</body></html>`;
}
