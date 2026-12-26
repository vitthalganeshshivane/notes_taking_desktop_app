import React, { useEffect, useState } from 'react';
import { X, Palette, HardDrive, Cloud, RefreshCw, AlertTriangle, Download, Upload, Trash2, Lock } from 'lucide-react';
import { useAppStore } from '../../stores/useAppStore.js';
import { PasswordInput } from '../../components/PasswordInput.jsx';

export function SettingsModal() {
  const settingsOpen = useAppStore((s) => s.settingsOpen);
  const settingsTab = useAppStore((s) => s.settingsTab);
  const openSettings = useAppStore((s) => s.openSettings);
  const closeSettings = useAppStore((s) => s.closeSettings);
  const preferences = useAppStore((s) => s.preferences);
  const setPreference = useAppStore((s) => s.setPreference);
  const syncStatus = useAppStore((s) => s.syncStatus);
  const refreshSyncStatus = useAppStore((s) => s.refreshSyncStatus);
  const triggerSync = useAppStore((s) => s.triggerSync);
  const loadNotes = useAppStore((s) => s.loadNotes);
  const loadFolders = useAppStore((s) => s.loadFolders);
  const showToast = useAppStore((s) => s.showToast);
  const vaultStatus = useAppStore((s) => s.vaultStatus);
  const refreshVaultStatus = useAppStore((s) => s.refreshVaultStatus);
  const unlockVault = useAppStore((s) => s.unlockVault);
  const lockVault = useAppStore((s) => s.lockVault);

  const [backups, setBackups] = useState([]);
  const [confirmRestoreId, setConfirmRestoreId] = useState(null);
  const [authMode, setAuthMode] = useState('login'); // 'login' | 'signup' | 'forgot'
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [vaultPasswordInput, setVaultPasswordInput] = useState('');
  const [vaultRecoverMode, setVaultRecoverMode] = useState(false);
  const [vaultOtpCode, setVaultOtpCode] = useState('');
  const [vaultNewPass, setVaultNewPass] = useState('');
  const [vaultMsg, setVaultMsg] = useState('');
  const [mcpToken, setMcpToken] = useState('');
  const [serverUrl, setServerUrl] = useState(preferences.syncServerUrl || 'https://notestakingdesktopapp.vercel.app');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [conflicts, setConflicts] = useState([]);
  const [cloudBackups, setCloudBackups] = useState([]);

  useEffect(() => {
    if (!settingsOpen || !window.electronAPI) return;
    if (settingsTab === 'backups') {
      window.electronAPI.backups.list().then(setBackups);
    } else if (settingsTab === 'sync') {
      refreshSyncStatus();
      window.electronAPI.sync.getConflicts().then(setConflicts);
      if (syncStatus.connected) {
        window.electronAPI.sync.listCloudBackups().then((r) => setCloudBackups(r.backups || [])).catch(() => {});
      }
    }
  }, [settingsOpen, settingsTab, syncStatus.connected]);

  if (!settingsOpen) return null;

  const handleCreateBackup = async () => {
    await window.electronAPI.backups.create('manual');
    const list = await window.electronAPI.backups.list();
    setBackups(list);
    showToast('Local backup created');
  };

  const handleRestoreBackup = async (id) => {
    await window.electronAPI.backups.restore(id);
    setConfirmRestoreId(null);
    await loadFolders();
    await loadNotes();
    const list = await window.electronAPI.backups.list();
    setBackups(list);
    showToast('Backup restored (pre-restore safety copy saved)');
  };

  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError('');
    try {
      await setPreference('syncServerUrl', serverUrl);
      if (authMode === 'signup') {
        const res = await window.electronAPI.sync.signup({ serverUrl, email, password, displayName });
        showToast(`Account connected! Synced ${res.enqueued} local items.`);
      } else {
        const res = await window.electronAPI.sync.login({ serverUrl, email, password });
        showToast(`Signed in! Synced ${res.enqueued} local items.`);
      }
      await loadFolders();
      await loadNotes();
      await refreshSyncStatus();
      const c = await window.electronAPI.sync.getConflicts();
      setConflicts(c);
    } catch (err) {
      setAuthError(err.message);
    } finally {
      setAuthBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={closeSettings}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 18px',
            borderBottom: '1px solid var(--border-hairline)'
          }}
        >
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              className={`toolbar-btn ${settingsTab === 'appearance' ? 'is-active' : ''}`}
              onClick={() => openSettings('appearance')}
            >
              <Palette size={14} /> Appearance
            </button>
            <button
              className={`toolbar-btn ${settingsTab === 'backups' ? 'is-active' : ''}`}
              onClick={() => openSettings('backups')}
            >
              <HardDrive size={14} /> Backups
            </button>
            <button
              className={`toolbar-btn ${settingsTab === 'sync' ? 'is-active' : ''}`}
              onClick={() => openSettings('sync')}
            >
              <Cloud size={14} /> Profile & Sync
            </button>
          </div>
          <button className="bubble-btn" onClick={closeSettings} aria-label="Close Settings">
            <X size={16} />
          </button>
        </div>

        <div style={{ padding: 20, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
          {settingsTab === 'appearance' && (
            <>
              <div>
                <div style={{ fontWeight: 600, marginBottom: 8 }}>Design Language</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  {[
                    {
                      id: 'liquid-glass',
                      title: 'Liquid Glass',
                      desc: 'Translucent navigation layers, subtle blur, and soft specular highlights.'
                    },
                    {
                      id: 'sequoia',
                      title: 'Sequoia Classic',
                      desc: 'Restrained solid-tinted sidebars, crisp hairline dividers, minimal chrome.'
                    }
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      onClick={() => setPreference('designLanguage', opt.id)}
                      style={{
                        textAlign: 'left',
                        padding: 12,
                        borderRadius: 10,
                        border:
                          preferences.designLanguage === opt.id
                            ? '2px solid var(--accent)'
                            : '1px solid var(--border-hairline)',
                        background: 'var(--bg-elevated)'
                      }}
                    >
                      <div style={{ fontWeight: 600, marginBottom: 4 }}>{opt.title}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.4 }}>{opt.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div style={{ fontWeight: 600, marginBottom: 8 }}>Appearance</div>
                <div style={{ display: 'flex', gap: 8 }}>
                  {['light', 'dark', 'system'].map((mode) => (
                    <button
                      key={mode}
                      className={preferences.appearance === mode ? 'btn-primary' : 'btn-secondary'}
                      onClick={() => setPreference('appearance', mode)}
                      style={{ textTransform: 'capitalize' }}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div>
                  <div style={{ fontWeight: 600, marginBottom: 6 }}>Canvas Width</div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    {['comfortable', 'wide'].map((w) => (
                      <button
                        key={w}
                        className={preferences.editorWidth === w ? 'btn-primary' : 'btn-secondary'}
                        onClick={() => setPreference('editorWidth', w)}
                        style={{ textTransform: 'capitalize' }}
                      >
                        {w}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <div style={{ fontWeight: 600, marginBottom: 6 }}>Editor Font Size ({preferences.fontSize}px)</div>
                  <input
                    type="range"
                    min={13}
                    max={20}
                    value={preferences.fontSize || 15}
                    onChange={(e) => setPreference('fontSize', Number(e.target.value))}
                    style={{ width: '100%' }}
                  />
                </div>
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={Boolean(preferences.minimizeToTray)}
                  onChange={(e) => setPreference('minimizeToTray', e.target.checked)}
                />
                Minimize to system tray on close
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={Boolean(preferences.launchAtStartup)}
                  onChange={(e) => setPreference('launchAtStartup', e.target.checked)}
                />
                Launch automatically at system startup
              </label>
            </>
          )}

          {settingsTab === 'backups' && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontWeight: 600 }}>Local Backups</div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    Verified with SHA-256 checksums. Restoring always saves a pre-restore safety copy.
                  </div>
                </div>
                <button className="btn-primary" onClick={handleCreateBackup}>
                  Create Backup Now
                </button>
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  className="btn-secondary"
                  onClick={async () => {
                    const res = await window.electronAPI.backups.exportWorkspace();
                    if (!res.canceled) showToast(`Exported ${res.noteCount} notes`);
                  }}
                >
                  <Download size={13} style={{ marginRight: 6 }} /> Export Workspace JSON
                </button>
                <button
                  className="btn-secondary"
                  onClick={async () => {
                    const res = await window.electronAPI.backups.importWorkspace();
                    if (!res.canceled) {
                      await loadFolders();
                      await loadNotes();
                      showToast(`Imported ${res.importedNotes} notes`);
                    }
                  }}
                >
                  <Upload size={13} style={{ marginRight: 6 }} /> Import Workspace JSON
                </button>
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={Boolean(preferences.autoBackupEnabled)}
                  onChange={(e) => setPreference('autoBackupEnabled', e.target.checked)}
                />
                Enable automatic periodic backups (rotates last 10)
              </label>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {backups.length === 0 ? (
                  <div style={{ fontSize: 13, color: 'var(--text-tertiary)' }}>No backups yet.</div>
                ) : (
                  backups.map((b) => (
                    <div
                      key={b.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '10px 12px',
                        borderRadius: 8,
                        background: 'var(--bg-elevated)',
                        border: '1px solid var(--border-hairline)'
                      }}
                    >
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 500 }}>{b.filename}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-tertiary)' }}>
                          {b.type} · {b.note_count} notes · {(b.size_bytes / 1024).toFixed(1)} KB
                        </div>
                      </div>
                      {confirmRestoreId === b.id ? (
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button className="btn-danger" onClick={() => handleRestoreBackup(b.id)}>
                            Confirm Restore
                          </button>
                          <button className="btn-secondary" onClick={() => setConfirmRestoreId(null)}>
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button className="btn-secondary" onClick={() => setConfirmRestoreId(b.id)}>
                          Restore
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </>
          )}

          {settingsTab === 'sync' && (
            <>
              {!syncStatus.connected ? (
                <form onSubmit={handleAuthSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                    Cloud sync is completely optional. Signing in preserves all{' '}
                    <strong>{syncStatus.pending.unsyncedNotes}</strong> local notes and{' '}
                    <strong>{syncStatus.pending.unsyncedFolders}</strong> folders and uploads them safely.
                  </div>

                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className={authMode === 'login' ? 'btn-primary' : 'btn-secondary'}
                      onClick={() => { setAuthMode('login'); setAuthError(''); }}
                    >
                      Sign In
                    </button>
                    <button
                      type="button"
                      className={authMode === 'signup' ? 'btn-primary' : 'btn-secondary'}
                      onClick={() => { setAuthMode('signup'); setAuthError(''); }}
                    >
                      Create Account
                    </button>
                    <button
                      type="button"
                      className={authMode === 'forgot' ? 'btn-primary' : 'btn-secondary'}
                      onClick={() => { setAuthMode('forgot'); setOtpSent(false); setAuthError(''); }}
                    >
                      Forgot Password
                    </button>
                  </div>

                  <input
                    placeholder="Backend Server URL (e.g. https://notestakingdesktopapp.vercel.app)"
                    value={serverUrl}
                    onChange={(e) => setServerUrl(e.target.value)}
                    required
                    style={{
                      padding: '8px 10px',
                      borderRadius: 8,
                      border: '1px solid var(--border-strong)',
                      background: 'var(--bg-input)'
                    }}
                  />
                  {authMode === 'signup' && (
                    <input
                      placeholder="Display Name"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      style={{
                        padding: '8px 10px',
                        borderRadius: 8,
                        border: '1px solid var(--border-strong)',
                        background: 'var(--bg-input)'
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
                      padding: '8px 10px',
                      borderRadius: 8,
                      border: '1px solid var(--border-strong)',
                      background: 'var(--bg-input)'
                    }}
                  />

                  {authMode === 'forgot' ? (
                    <>
                      {!otpSent ? (
                        <button
                          type="button"
                          className="btn-primary"
                          disabled={authBusy || !email}
                          onClick={async () => {
                            setAuthBusy(true);
                            setAuthError('');
                            try {
                              await window.electronAPI.vault.requestOtp({
                                serverUrl,
                                email,
                                purpose: 'account_password_reset'
                              });
                              setOtpSent(true);
                              showToast('OTP sent to your email');
                            } catch (err) {
                              setAuthError(err.message);
                            } finally {
                              setAuthBusy(false);
                            }
                          }}
                        >
                          {authBusy ? 'Sending OTP...' : 'Send Email OTP'}
                        </button>
                      ) : (
                        <>
                          <input
                            placeholder="6-digit Email OTP"
                            value={otpCode}
                            onChange={(e) => setOtpCode(e.target.value)}
                            maxLength={6}
                            required
                            style={{
                              padding: '8px 10px',
                              borderRadius: 8,
                              border: '1px solid var(--border-strong)',
                              background: 'var(--bg-input)'
                            }}
                          />
                          <PasswordInput
                            placeholder="New Account Password (min 8 chars)"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            minLength={8}
                            required
                          />
                          <button
                            type="button"
                            className="btn-primary"
                            disabled={authBusy}
                            onClick={async () => {
                              setAuthBusy(true);
                              setAuthError('');
                              try {
                                await window.electronAPI.vault.resetAccountPassword({
                                  serverUrl,
                                  email,
                                  otp: otpCode,
                                  newPassword: password
                                });
                                showToast('Account password reset! You can sign in now.');
                                setAuthMode('login');
                                setOtpSent(false);
                                setOtpCode('');
                              } catch (err) {
                                setAuthError(err.message);
                              } finally {
                                setAuthBusy(false);
                              }
                            }}
                          >
                            {authBusy ? 'Resetting...' : 'Verify OTP & Reset Password'}
                          </button>
                        </>
                      )}
                      {authError && <div style={{ color: 'var(--danger)', fontSize: 12.5 }}>{authError}</div>}
                    </>
                  ) : (
                    <>
                      <PasswordInput
                        placeholder="Password (min 8 characters)"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                        minLength={8}
                      />
                      {authError && <div style={{ color: 'var(--danger)', fontSize: 12.5 }}>{authError}</div>}
                      <button type="submit" className="btn-primary" disabled={authBusy}>
                        {authBusy ? 'Connecting...' : authMode === 'signup' ? 'Create Account & Sync Local Notes' : 'Sign In & Sync'}
                      </button>
                    </>
                  )}
                </form>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div
                    style={{
                      padding: 14,
                      borderRadius: 12,
                      background: 'var(--bg-elevated)',
                      border: '1px solid var(--border-hairline)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 12
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <div
                        style={{
                          width: 42,
                          height: 42,
                          borderRadius: '50%',
                          background: 'var(--accent)',
                          color: '#fff',
                          fontSize: 16,
                          fontWeight: 700,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0
                        }}
                      >
                        {(syncStatus.account?.display_name || syncStatus.account?.email || 'U').slice(0, 2).toUpperCase()}
                      </div>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 15 }}>
                          {syncStatus.account?.display_name || syncStatus.account?.email?.split('@')[0]}
                        </div>
                        <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                          {syncStatus.account?.email}
                        </div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-tertiary)', marginTop: 2 }}>
                          Server: {syncStatus.account?.server_url} · Cursor: {syncStatus.account?.last_sync_cursor ?? 0} · Queued: {syncStatus.pending.queuedCount} ·{' '}
                          {syncStatus.secureStorageAvailable ? 'OS Keychain Protected' : 'Session Memory Only'}
                        </div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button className="btn-primary" onClick={() => triggerSync({ silent: false })} disabled={syncStatus.isSyncing}>
                        <RefreshCw size={13} style={{ marginRight: 5 }} />
                        {syncStatus.isSyncing ? 'Syncing...' : 'Sync Now'}
                      </button>
                      <button
                        className="btn-secondary"
                        onClick={async () => {
                          await window.electronAPI.sync.logout();
                          await refreshSyncStatus();
                          showToast('Signed out (local notes kept)');
                        }}
                      >
                        Sign Out
                      </button>
                    </div>
                  </div>

                  {/* Auto-Sync Settings Card */}
                  <div
                    style={{
                      padding: 12,
                      borderRadius: 10,
                      background: 'var(--bg-elevated)',
                      border: '1px solid var(--border-hairline)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: 10
                    }}
                  >
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 500 }}>
                      <input
                        type="checkbox"
                        checked={preferences.autoSyncEnabled !== false}
                        onChange={(e) => setPreference('autoSyncEnabled', e.target.checked)}
                      />
                      Auto-Sync in background
                    </label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Every:</span>
                      {[1, 2, 3].map((mins) => (
                        <button
                          key={mins}
                          type="button"
                          className={(preferences.autoSyncIntervalMinutes || 1) === mins ? 'btn-primary' : 'btn-secondary'}
                          style={{ padding: '4px 10px', fontSize: 12 }}
                          disabled={preferences.autoSyncEnabled === false}
                          onClick={() => setPreference('autoSyncIntervalMinutes', mins)}
                        >
                          {mins} min
                        </button>
                      ))}
                    </div>
                  </div>

                  {conflicts.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6, color: 'var(--warning)' }}>
                        <AlertTriangle size={15} /> Sync Conflicts ({conflicts.length})
                      </div>
                      {conflicts.map((c) => (
                        <div
                          key={c.id}
                          style={{
                            padding: 12,
                            borderRadius: 8,
                            background: 'var(--warning-soft)',
                            border: '1px solid var(--border-hairline)'
                          }}
                        >
                          <div style={{ fontWeight: 600, marginBottom: 4 }}>{c.title}</div>
                          <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 8 }}>
                            Local copy: {c.content_text?.slice(0, 120)}...
                          </div>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button
                              className="btn-secondary"
                              onClick={async () => {
                                await window.electronAPI.sync.resolveConflict({
                                  conflictNoteId: c.id,
                                  resolution: 'keep_both'
                                });
                                setConflicts(await window.electronAPI.sync.getConflicts());
                                await loadNotes();
                              }}
                            >
                              Keep Both
                            </button>
                            <button
                              className="btn-primary"
                              onClick={async () => {
                                await window.electronAPI.sync.resolveConflict({
                                  conflictNoteId: c.id,
                                  resolution: 'keep_conflict_as_primary'
                                });
                                setConflicts(await window.electronAPI.sync.getConflicts());
                                await loadNotes();
                              }}
                            >
                              Use Local Version
                            </button>
                            <button
                              className="btn-danger"
                              onClick={async () => {
                                await window.electronAPI.sync.resolveConflict({
                                  conflictNoteId: c.id,
                                  resolution: 'discard_conflict'
                                });
                                setConflicts(await window.electronAPI.sync.getConflicts());
                                await loadNotes();
                              }}
                            >
                              Discard Conflict Copy
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      className="btn-secondary"
                      onClick={async () => {
                        await window.electronAPI.sync.createCloudBackup();
                        const res = await window.electronAPI.sync.listCloudBackups();
                        setCloudBackups(res.backups || []);
                        showToast('Cloud backup snapshot saved');
                      }}
                    >
                      Create Cloud Backup ({cloudBackups.length})
                    </button>
                    <button
                      className="btn-secondary"
                      onClick={async () => {
                        const data = await window.electronAPI.sync.exportAccount();
                        showToast(`Account export ready (${data.notes?.length || 0} notes)`);
                      }}
                    >
                      Export Account JSON
                    </button>
                    <button
                      className="btn-danger"
                      onClick={async () => {
                        await window.electronAPI.sync.deleteAccount();
                        await refreshSyncStatus();
                        showToast('Cloud account deleted (local notes preserved)');
                      }}
                    >
                      <Trash2 size={13} style={{ marginRight: 5 }} /> Delete Cloud Account
                    </button>
                  </div>

                  {/* Gemini MCP Connector Card */}
                  <div
                    style={{
                      padding: 14,
                      borderRadius: 12,
                      background: 'var(--bg-elevated)',
                      border: '1px solid var(--border-hairline)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8
                    }}
                  >
                    <div style={{ fontWeight: 600, fontSize: 13.5 }}>Connect to Gemini (MCP Server)</div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                      Use URL{' '}
                      <code style={{ background: 'var(--bg-input)', padding: '2px 5px', borderRadius: 4 }}>
                        {(syncStatus.account?.server_url || 'https://notestakingdesktopapp.vercel.app').replace(/\/+$/, '')}/mcp
                      </code>{' '}
                      in Gemini Custom Connectors with a personal Bearer token:
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button
                        className="btn-primary"
                        onClick={async () => {
                          try {
                            const res = await window.electronAPI.sync.generateMcpToken();
                            setMcpToken(res.token);
                            navigator.clipboard?.writeText(res.token);
                            showToast('MCP token generated & copied!');
                          } catch (err) {
                            showToast(err.message, 'error');
                          }
                        }}
                      >
                        Generate Gemini MCP Token
                      </button>
                      <button
                        className="btn-secondary"
                        onClick={() => {
                          const url = `${(syncStatus.account?.server_url || 'https://notestakingdesktopapp.vercel.app').replace(/\/+$/, '')}/mcp`;
                          navigator.clipboard?.writeText(url);
                          showToast('MCP URL copied!');
                        }}
                      >
                        Copy MCP URL
                      </button>
                      {mcpToken && (
                        <button
                          className="btn-secondary"
                          onClick={async () => {
                            await window.electronAPI.sync.revokeMcpToken();
                            setMcpToken('');
                            showToast('MCP token revoked');
                          }}
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                    {mcpToken && (
                      <div
                        style={{
                          padding: 8,
                          borderRadius: 6,
                          background: 'var(--bg-input)',
                          fontFamily: 'var(--font-mono)',
                          fontSize: 11.5,
                          wordBreak: 'break-all',
                          userSelect: 'text'
                        }}
                      >
                        Authorization: Bearer {mcpToken}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Vault Encryption & Email OTP Recovery Section */}
              <div
                style={{
                  marginTop: 8,
                  padding: 14,
                  borderRadius: 12,
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border-hairline)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
                  <Lock size={15} style={{ color: 'var(--accent)' }} />
                  <span>Encrypted Files Vault (AES-256-GCM)</span>
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  Status: {!vaultStatus.configured ? 'Not Configured' : vaultStatus.unlocked ? 'Unlocked' : 'Locked'}
                </div>

                {!vaultStatus.configured ? (
                  <div style={{ display: 'flex', gap: 8 }}>
                    <PasswordInput
                      placeholder="Set Vault Password (min 6 chars)"
                      value={vaultPasswordInput}
                      onChange={(e) => setVaultPasswordInput(e.target.value)}
                      style={{ flex: 1 }}
                    />
                    <button
                      className="btn-primary"
                      onClick={async () => {
                        setVaultMsg('');
                        try {
                          await window.electronAPI.vault.setup(vaultPasswordInput);
                          await refreshVaultStatus();
                          setVaultPasswordInput('');
                          showToast('Encryption Vault created!');
                        } catch (err) {
                          setVaultMsg(err.message);
                        }
                      }}
                    >
                      Enable Vault
                    </button>
                  </div>
                ) : (
                  <>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      {vaultStatus.unlocked ? (
                        <button className="btn-secondary" onClick={lockVault}>
                          Lock Vault Now
                        </button>
                      ) : (
                        <>
                          <PasswordInput
                            placeholder="Vault Password"
                            value={vaultPasswordInput}
                            onChange={(e) => setVaultPasswordInput(e.target.value)}
                            style={{ flex: 1 }}
                          />
                          <button
                            className="btn-primary"
                            onClick={async () => {
                              setVaultMsg('');
                              try {
                                await unlockVault(vaultPasswordInput);
                                setVaultPasswordInput('');
                              } catch (err) {
                                setVaultMsg(err.message);
                              }
                            }}
                          >
                            Unlock Vault
                          </button>
                        </>
                      )}

                      {syncStatus.connected && (
                        <button
                          className="btn-secondary"
                          onClick={async () => {
                            setVaultMsg('');
                            setVaultRecoverMode(true);
                            try {
                              await window.electronAPI.vault.requestOtp({ purpose: 'vault_password_reset' });
                              showToast(`Recovery OTP sent to ${syncStatus.account?.email}`);
                            } catch (err) {
                              setVaultMsg(err.message);
                            }
                          }}
                        >
                          Forgot Vault Password? Send Email OTP
                        </button>
                      )}
                    </div>

                    {vaultRecoverMode && syncStatus.connected && (
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
                        <input
                          placeholder="6-digit Email OTP"
                          value={vaultOtpCode}
                          onChange={(e) => setVaultOtpCode(e.target.value)}
                          maxLength={6}
                          style={{
                            width: 140,
                            padding: '7px 10px',
                            borderRadius: 8,
                            border: '1px solid var(--border-strong)',
                            background: 'var(--bg-input)'
                          }}
                        />
                        <PasswordInput
                          placeholder="New Vault Password (min 6 chars)"
                          value={vaultNewPass}
                          onChange={(e) => setVaultNewPass(e.target.value)}
                          style={{ flex: 1 }}
                        />
                        <button
                          className="btn-primary"
                          onClick={async () => {
                            setVaultMsg('');
                            try {
                              await window.electronAPI.vault.recoverWithOtp({
                                otp: vaultOtpCode,
                                newPassword: vaultNewPass
                              });
                              await refreshVaultStatus();
                              setVaultRecoverMode(false);
                              setVaultOtpCode('');
                              setVaultNewPass('');
                              showToast('Vault password reset & unlocked!');
                            } catch (err) {
                              setVaultMsg(err.message);
                            }
                          }}
                        >
                          Verify OTP & Reset
                        </button>
                      </div>
                    )}
                  </>
                )}
                {vaultMsg && <div style={{ color: 'var(--danger)', fontSize: 12 }}>{vaultMsg}</div>}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
