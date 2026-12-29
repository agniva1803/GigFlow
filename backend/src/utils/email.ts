import nodemailer, { Transporter } from 'nodemailer';
import { escapeHtml, sanitizeHeaderValue } from './security';

interface EmailPayload {
  to: string;
  subject: string;
  html: string;
}

let transporter: Transporter | null = null;

const getTransporter = (): Transporter | null => {
  if (transporter) return transporter;

  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS } = process.env;
  if (!SMTP_HOST || !SMTP_PORT || !SMTP_USER || !SMTP_PASS) {
    return null;
  }

  transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT),
    secure: Number(SMTP_PORT) === 465,
    auth: { user: SMTP_USER, pass: SMTP_PASS },
  });

  return transporter;
};

/**
 * Sends an email if SMTP env vars are configured; otherwise logs the email
 * to the console. This means the notification feature is fully exercised in
 * local/dev/demo environments without requiring real SMTP credentials, while
 * still being production-ready behind a single env var configuration.
 */
export const sendEmail = async (payload: EmailPayload): Promise<void> => {
  const client = getTransporter();
  const from = process.env.SMTP_FROM ?? 'GigFlow <noreply@gigflow.app>';

  if (!client) {
    console.log(`📧 [email:dev-mode] to=${payload.to} subject="${payload.subject}"`);
    return;
  }

  try {
    await client.sendMail({ from, to: payload.to, subject: payload.subject, html: payload.html });
  } catch (error) {
    // Email failures should never break the request that triggered them
    console.error('Failed to send email (non-fatal):', error);
  }
};

// Everything interpolated below is user-controlled (lead names, user names).
// Names are HTML-escaped in the body and CR/LF-stripped in the subject, so a
// lead named `<img src=x onerror=...>` or `x\r\nBcc: attacker@evil.com`
// cannot inject markup or extra mail headers.
export const buildLeadAssignedEmail = (leadName: string, assignerName: string): { subject: string; html: string } => ({
  subject: sanitizeHeaderValue(`New lead assigned: ${leadName}`),
  html: `
    <div style="font-family: sans-serif; max-width: 480px;">
      <h2 style="color: #0284c7;">You've been assigned a lead</h2>
      <p><strong>${escapeHtml(assignerName)}</strong> assigned you the lead <strong>${escapeHtml(leadName)}</strong> on GigFlow.</p>
      <p>Log in to your dashboard to follow up.</p>
    </div>
  `,
});

export const buildStatusChangedEmail = (
  leadName: string,
  fromStatus: string,
  toStatus: string
): { subject: string; html: string } => ({
  subject: sanitizeHeaderValue(`Lead status updated: ${leadName} → ${toStatus}`),
  html: `
    <div style="font-family: sans-serif; max-width: 480px;">
      <h2 style="color: #0284c7;">Lead status changed</h2>
      <p><strong>${escapeHtml(leadName)}</strong> moved from <strong>${escapeHtml(fromStatus)}</strong> to <strong>${escapeHtml(toStatus)}</strong>.</p>
    </div>
  `,
});
