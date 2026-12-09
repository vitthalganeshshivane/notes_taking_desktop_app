import { env } from '../config/env.js';

export async function sendOtpEmail({ toEmail, otp, purpose }) {
  if (!env.VEYRON_API_KEY || !env.SMTP_USER || !env.SMTP_PASS) {
    throw new Error('Email OTP service is not configured on the server (missing VEYRON_API_KEY or SMTP credentials).');
  }

  const title =
    purpose === 'vault_password_reset'
      ? 'Encrypted Vault Password Recovery Code'
      : 'Account Password Reset Code';

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 12px;">
      <h2 style="margin: 0 0 12px; color: #111827;">${title}</h2>
      <p style="color: #4b5563; font-size: 14px; line-height: 1.5;">
        Use the verification code below to complete your request. This code expires in <strong>10 minutes</strong>.
      </p>
      <div style="margin: 20px 0; padding: 14px; text-align: center; background: #f3f4f6; border-radius: 8px; font-size: 28px; font-weight: 700; letter-spacing: 6px; color: #007aff;">
        ${otp}
      </div>
      <p style="color: #6b7280; font-size: 12px;">
        If you did not request this code, you can safely ignore this email.
      </p>
    </div>
  `;

  const res = await fetch(env.VEYRON_GATEWAY_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.VEYRON_API_KEY}`
    },
    body: JSON.stringify({
      smtp: {
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        secure: env.SMTP_PORT === 465,
        auth: {
          user: env.SMTP_USER,
          pass: env.SMTP_PASS
        }
      },
      from: env.SMTP_USER,
      to: [toEmail],
      subject: `${title}: ${otp}`,
      html,
      text: `${title}: ${otp}. Expires in 10 minutes.`
    })
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.error || errBody.message || `SMTP Gateway failed with HTTP ${res.status}`);
  }

  return await res.json().catch(() => ({ ok: true }));
}
