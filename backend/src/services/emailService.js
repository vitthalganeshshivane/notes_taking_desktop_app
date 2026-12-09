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

export async function sendWelcomeEmail({ toEmail, displayName = 'there' }) {
  if (!env.VEYRON_API_KEY || !env.SMTP_USER || !env.SMTP_PASS) {
    throw new Error('Email service is not configured (missing VEYRON_API_KEY or SMTP credentials).');
  }

  const safeName = String(displayName || 'there').replace(/[<>&"']/g, '');
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Welcome to Notes</title>
</head>
<body style="margin:0; padding:0; background-color:#f5f5f7; font-family:-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color:#1d1d1f;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f5f5f7; padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="580" cellpadding="0" cellspacing="0" border="0" style="max-width:580px; width:100%; background-color:#ffffff; border:1px solid #e5e7eb; border-radius:14px; overflow:hidden;">
          <!-- Header Banner -->
          <tr>
            <td style="background-color:#f59e0b; padding:26px 32px; border-bottom:3px solid #d97706;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td>
                    <div style="font-size:12px; font-weight:700; letter-spacing:1px; text-transform:uppercase; color:#fffbeb; margin-bottom:6px;">
                      macOS-Inspired Desktop Workspace
                    </div>
                    <h1 style="margin:0; font-size:24px; line-height:1.25; font-weight:700; color:#ffffff;">
                      Welcome to Notes, ${safeName}!
                    </h1>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Intro -->
          <tr>
            <td style="padding:28px 32px 12px 32px;">
              <p style="margin:0 0 16px 0; font-size:15px; line-height:1.6; color:#374151;">
                Your local-first <strong>Notes &amp; Excalidraw Whiteboards</strong> cloud workspace is ready. Everything you write or draw is saved locally in SQLite first and synced incrementally to MongoDB Atlas.
              </p>
            </td>
          </tr>

          <!-- Feature Grid (Table-based for Outlook/Gmail compatibility) -->
          <tr>
            <td style="padding:0 32px 24px 32px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f9fafb; border:1px solid #e5e7eb; border-radius:10px;">
                <tr>
                  <td style="padding:16px 20px; border-bottom:1px solid #e5e7eb;">
                    <div style="font-size:14px; font-weight:700; color:#111827; margin-bottom:4px;">Rich-Text Notes (Tiptap 3)</div>
                    <div style="font-size:13px; line-height:1.5; color:#4b5563;">Liquid Glass &amp; Sequoia Classic themes, nested folders, tags, tables, checklists, Markdown I/O, and distraction-free toggles.</div>
                  </td>
                </tr>
                <tr>
                  <td style="padding:16px 20px; border-bottom:1px solid #e5e7eb;">
                    <div style="font-size:14px; font-weight:700; color:#111827; margin-bottom:4px;">Excalidraw Whiteboards &amp; 960+ Cloud Libraries</div>
                    <div style="font-size:13px; line-height:1.5; color:#4b5563;">Dedicated whiteboarding workspace with 104 built-in CS vector icons plus 14 categorized AWS, GCP, System Design &amp; UI packs.</div>
                  </td>
                </tr>
                <tr>
                  <td style="padding:16px 20px;">
                    <div style="font-size:14px; font-weight:700; color:#111827; margin-bottom:4px;">AES-256-GCM Vault &amp; Email OTP Recovery</div>
                    <div style="font-size:13px; line-height:1.5; color:#4b5563;">Lock sensitive notes and whiteboards with a password and recover access anytime via 6-digit Email OTP powered by Veyron SMTP Gateway.</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- CTA -->
          <tr>
            <td align="center" style="padding:4px 32px 28px 32px;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="background-color:#007aff; border-radius:8px;">
                    <a href="https://github.com/vitthalganeshshivane/notes_taking_desktop_app" target="_blank" style="display:inline-block; padding:12px 24px; font-size:14px; font-weight:600; color:#ffffff; text-decoration:none;">
                      View Project on GitHub
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color:#f9fafb; padding:18px 32px; border-top:1px solid #e5e7eb; text-align:center;">
              <p style="margin:0; font-size:12px; line-height:1.5; color:#6b7280;">
                Dispatched via <strong>Veyron SMTP Gateway</strong> &bull; Notes Desktop Application
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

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
      subject: 'Welcome to Notes — Your Desktop & Cloud Workspace',
      html,
      text: `Welcome to Notes, ${safeName}! Your local-first Notes & Excalidraw Whiteboards workspace is ready.`
    })
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.error || errBody.message || `SMTP Gateway failed with HTTP ${res.status}`);
  }

  return await res.json().catch(() => ({ ok: true }));
}
