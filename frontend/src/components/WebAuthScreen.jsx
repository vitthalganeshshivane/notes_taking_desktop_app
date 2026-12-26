import React, { useState } from 'react';
import { Cloud, Sparkles } from 'lucide-react';
import { PasswordInput } from './PasswordInput.jsx';

export function WebAuthScreen({ onAuthenticated }) {
  const [mode, setMode] = useState('login');
  const [serverUrl, setServerUrl] = useState('https://notestakingdesktopapp.vercel.app');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setInfo('');
    try {
      if (mode === 'signup') {
        await window.electronAPI.sync.signup({ serverUrl, email, password, displayName });
        onAuthenticated();
      } else if (mode === 'login') {
        await window.electronAPI.sync.login({ serverUrl, email, password });
        onAuthenticated();
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleRequestOtp = async () => {
    setBusy(true);
    setError('');
    setInfo('');
    try {
      await window.electronAPI.vault.requestOtp({ serverUrl, email, purpose: 'password_reset' });
      setOtpSent(true);
      setInfo('OTP sent to your email.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleResetPassword = async () => {
    setBusy(true);
    setError('');
    setInfo('');
    try {
      await window.electronAPI.vault.resetAccountPassword({ serverUrl, email, otp, newPassword });
      setMode('login');
      setOtpSent(false);
      setOtp('');
      setNewPassword('');
      setInfo('Password updated! You can now sign in.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      style={{
        height: '100vh',
        width: '100vw',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'var(--bg-canvas)',
        padding: 20
      }}
    >
      <div
        className="modal-card"
        style={{
          maxWidth: 420,
          width: '100%',
          padding: 28,
          display: 'flex',
          flexDirection: 'column',
          gap: 16
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <img
            src="/icon.png"
            alt="Notes"
            style={{ width: 44, height: 44, borderRadius: 10 }}
          />
          <div>
            <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--text-primary)' }}>
              Notes &amp; Whiteboards
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 4 }}>
              <Cloud size={12} /> Online Cloud Workspace
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            className={mode === 'login' ? 'btn-primary' : 'btn-secondary'}
            onClick={() => { setMode('login'); setError(''); setInfo(''); }}
          >
            Sign In
          </button>
          <button
            type="button"
            className={mode === 'signup' ? 'btn-primary' : 'btn-secondary'}
            onClick={() => { setMode('signup'); setError(''); setInfo(''); }}
          >
            Create Account
          </button>
          <button
            type="button"
            className={mode === 'forgot' ? 'btn-primary' : 'btn-secondary'}
            onClick={() => { setMode('forgot'); setOtpSent(false); setError(''); setInfo(''); }}
          >
            Forgot
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <input
            placeholder="Backend Server URL"
            value={serverUrl}
            onChange={(e) => setServerUrl(e.target.value)}
            required
            style={{
              padding: '9px 11px',
              borderRadius: 8,
              border: '1px solid var(--border-strong)',
              background: 'var(--bg-input)',
              color: 'var(--text-primary)'
            }}
          />

          {mode === 'signup' && (
            <input
              placeholder="Display Name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              style={{
                padding: '9px 11px',
                borderRadius: 8,
                border: '1px solid var(--border-strong)',
                background: 'var(--bg-input)',
                color: 'var(--text-primary)'
              }}
            />
          )}

          <input
            type="email"
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            style={{
              padding: '9px 11px',
              borderRadius: 8,
              border: '1px solid var(--border-strong)',
              background: 'var(--bg-input)',
              color: 'var(--text-primary)'
            }}
          />

          {mode === 'forgot' ? (
            <>
              {!otpSent ? (
                <button type="button" className="btn-primary" disabled={busy || !email} onClick={handleRequestOtp}>
                  {busy ? 'Sending OTP...' : 'Send Email OTP'}
                </button>
              ) : (
                <>
                  <input
                    placeholder="6-digit Email OTP"
                    value={otp}
                    onChange={(e) => setOtp(e.target.value)}
                    style={{
                      padding: '9px 11px',
                      borderRadius: 8,
                      border: '1px solid var(--border-strong)',
                      background: 'var(--bg-input)',
                      color: 'var(--text-primary)'
                    }}
                  />
                  <PasswordInput
                    placeholder="New Password (min 8 chars)"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                  />
                  <button type="button" className="btn-primary" disabled={busy} onClick={handleResetPassword}>
                    {busy ? 'Resetting...' : 'Reset Password'}
                  </button>
                </>
              )}
            </>
          ) : (
            <>
              <PasswordInput
                placeholder="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <button type="submit" className="btn-primary" disabled={busy} style={{ marginTop: 4 }}>
                {busy ? 'Connecting...' : mode === 'signup' ? 'Create Cloud Account' : 'Sign In to Workspace'}
              </button>
            </>
          )}

          {error && <div style={{ fontSize: 12, color: 'var(--danger)' }}>{error}</div>}
          {info && <div style={{ fontSize: 12, color: 'var(--accent)' }}>{info}</div>}
        </form>

        <div style={{ fontSize: 11, color: 'var(--text-tertiary)', display: 'flex', alignItems: 'center', gap: 6 }}>
          <Sparkles size={12} /> Synced live with your Desktop App &amp; Gemini MCP
        </div>
      </div>
    </div>
  );
}
