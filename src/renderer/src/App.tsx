import { FormEvent, ReactElement, useEffect, useState } from 'react';
import type { AuthEvent, AuthResult, AuthStatus, Profile } from '../../shared/types';
import { isAllowedCodexLoginUrl } from '../../shared/validation';

type ProfileForm = {
  id?: string;
  label: string;
  email: string;
  password: string;
};

const emptyProfileForm: ProfileForm = {
  label: '',
  email: '',
  password: ''
};

const statusLabel: Record<AuthStatus, string> = {
  idle: 'Idle',
  running: 'Running',
  approval_email: 'Approval email',
  otp_waiting: 'OTP lookup',
  manual_otp_required: 'Manual OTP',
  password_reset: 'Password reset',
  verifying: 'Verifying',
  success: 'Success',
  failed: 'Failed'
};

export function App(): ReactElement {
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState('');
  const [profileForm, setProfileForm] = useState<ProfileForm>(emptyProfileForm);
  const [loginUrl, setLoginUrl] = useState('');
  const [headless, setHeadless] = useState(true);
  const [autoResetPassword, setAutoResetPassword] = useState(true);
  const [authStatus, setAuthStatus] = useState<AuthStatus>('idle');
  const [logs, setLogs] = useState<AuthEvent[]>([]);
  const [result, setResult] = useState<AuthResult | null>(null);
  const [manualOtp, setManualOtp] = useState('');
  const [error, setError] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);

  const isRunning =
    authStatus === 'running' ||
    authStatus === 'approval_email' ||
    authStatus === 'otp_waiting' ||
    authStatus === 'manual_otp_required' ||
    authStatus === 'password_reset' ||
    authStatus === 'verifying';
  const isEditingProfile = Boolean(profileForm.id);
  const urlAllowed = loginUrl.trim().length === 0 || isAllowedCodexLoginUrl(loginUrl);
  const selectedProfile = profiles.find((profile) => profile.id === selectedProfileId);
  const dialLabel = result ? (result.success ? 'Live' : 'Error') : isRunning ? 'Running' : 'Ready';
  const dialCaption = result?.success
    ? 'Codex authorized'
    : isRunning
      ? 'Authorization running'
      : 'Ready to authorize';

  useEffect(() => {
    void loadProfiles();
    void window.automater.authStatus().then((state) => setAuthStatus(state.status));

    return window.automater.onAuthEvent((event) => {
      setAuthStatus(event.status);
      setLogs((current) => [event, ...current].slice(0, 80));

      if (event.result) {
        setResult(event.result);
      }
    });
  }, []);

  async function loadProfiles(): Promise<void> {
    const loadedProfiles = await window.automater.profilesList();
    setProfiles(loadedProfiles);

    if (!selectedProfileId && loadedProfiles[0]) {
      setSelectedProfileId(loadedProfiles[0].id);
    }
  }

  async function handleProfileSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError('');

    try {
      if (isEditingProfile && profileForm.id) {
        await window.automater.profilesUpdate({
          id: profileForm.id,
          label: profileForm.label,
          email: profileForm.email,
          password: profileForm.password || undefined
        });
      } else {
        await window.automater.profilesCreate(profileForm);
      }

      setProfileForm(emptyProfileForm);
      await loadProfiles();
      setSettingsOpen(true);
    } catch (caughtError) {
      setError(errorMessage(caughtError));
    }
  }

  async function deleteProfile(profile: Profile): Promise<void> {
    const confirmed = window.confirm(`Delete profile "${profile.label}"?`);

    if (!confirmed) {
      return;
    }

    setError('');

    try {
      await window.automater.profilesDelete(profile.id);

      if (selectedProfileId === profile.id) {
        setSelectedProfileId('');
      }

      await loadProfiles();
    } catch (caughtError) {
      setError(errorMessage(caughtError));
    }
  }

  function editProfile(profile: Profile): void {
    setProfileForm({
      id: profile.id,
      label: profile.label,
      email: profile.email,
      password: ''
    });
    setSettingsOpen(true);
  }

  async function startAuth(): Promise<void> {
    setError('');
    setResult(null);
    setLogs([]);

    if (!selectedProfileId) {
      setError('Select a profile first.');
      return;
    }

    if (!isAllowedCodexLoginUrl(loginUrl)) {
      setError('Enter an allowed OpenAI/Codex HTTPS login URL.');
      return;
    }

    const authResult = await window.automater.authStart({
      profileId: selectedProfileId,
      loginUrl,
      headless,
      autoResetPassword
    });

    setResult(authResult);
    setAuthStatus(authResult.status);
  }

  async function cancelAuth(): Promise<void> {
    await window.automater.authCancel();
    setAuthStatus('failed');
  }

  async function submitManualOtp(): Promise<void> {
    setError('');

    try {
      await window.automater.authSubmitManualOtp(manualOtp);
      setManualOtp('');
    } catch (caughtError) {
      setError(errorMessage(caughtError));
    }
  }

  return (
    <main className="app-shell">
      <div className="ambient ambient-one" />
      <div className="ambient ambient-two" />
      <section className="workspace">
        <header className="topbar">
          <div className="brand-block">
            <div className="brand-mark">A</div>
            <div>
              <h1>AutoMater</h1>
              <p>Codex authorization console</p>
            </div>
          </div>

          <div className="topbar-actions">
            <span className={`status-pill status-${authStatus}`}>{statusLabel[authStatus]}</span>
            <button
              type="button"
              className="settings-button"
              aria-label="Open profile settings"
              onClick={() => setSettingsOpen(true)}
            >
              <svg aria-hidden="true" viewBox="0 0 24 24">
                <path d="M12 8.3a3.7 3.7 0 1 0 0 7.4 3.7 3.7 0 0 0 0-7.4Z" />
                <path d="M19.4 13.5a7.9 7.9 0 0 0 .1-1.5 7.9 7.9 0 0 0-.1-1.5l2-1.5-2-3.5-2.4 1a8.2 8.2 0 0 0-2.5-1.4L14.2 2h-4.4l-.4 3.1A8.2 8.2 0 0 0 7 6.5l-2.4-1-2 3.5 2 1.5a7.9 7.9 0 0 0-.1 1.5c0 .5 0 1 .1 1.5l-2 1.5 2 3.5 2.4-1a8.2 8.2 0 0 0 2.5 1.4l.4 3.1h4.4l.4-3.1a8.2 8.2 0 0 0 2.5-1.4l2.4 1 2-3.5-2.2-1.5Z" />
              </svg>
            </button>
          </div>
        </header>

        <section className="auth-panel">
          <div className="auth-header">
            <div>
              <h2>Authorization</h2>
              <p>Run a saved profile against your local Codex login URL.</p>
            </div>
            {result ? (
              <div className={`result-badge ${result.success ? 'result-success' : 'result-failed'}`}>
                {result.success ? 'success' : 'false'}
              </div>
            ) : null}
          </div>

          <div className={`boost-dial dial-${authStatus}`}>
            <div className="dial-ring">
              <div className="dial-core">
                <svg aria-hidden="true" viewBox="0 0 24 24">
                  <path d="M12 4.5v4.8" />
                  <path d="M7.4 7.4a6.5 6.5 0 1 0 9.2 0" />
                </svg>
                <strong>{dialLabel}</strong>
              </div>
            </div>
            <h3>{dialCaption}</h3>
            <p>{selectedProfile ? selectedProfile.label : 'Open settings to select a profile'}</p>
          </div>

          <div className="selected-profile-card">
            <div>
              <span>Login profile</span>
              <strong>{selectedProfile ? selectedProfile.label : 'No profile selected'}</strong>
              <p>{selectedProfile ? selectedProfile.email : 'Open settings to add or choose a ChatGPT profile.'}</p>
            </div>
            <button type="button" className="ghost-button" onClick={() => setSettingsOpen(true)}>
              Profiles
            </button>
          </div>

          <div className="url-panel">
            <label>
              Codex login URL
              <textarea
                value={loginUrl}
                onChange={(event) => setLoginUrl(event.target.value)}
                placeholder="https://auth.openai.com/..."
                rows={4}
              />
            </label>
            {!urlAllowed ? <p className="field-error">Only OpenAI/Codex HTTPS login URLs are allowed.</p> : null}

            <div className="control-row">
              <div className="switch-stack">
                <label className="switch-row">
                  <input
                    type="checkbox"
                    checked={!headless}
                    onChange={(event) => setHeadless(!event.target.checked)}
                  />
                  Debug visible browser
                </label>
                <label className="switch-row">
                  <input
                    type="checkbox"
                    checked={autoResetPassword}
                    onChange={(event) => setAutoResetPassword(event.target.checked)}
                  />
                  Auto reset wrong password
                </label>
              </div>
              <div className="button-row">
                {isRunning ? (
                  <button className="danger-button" type="button" onClick={() => void cancelAuth()}>
                    Cancel
                  </button>
                ) : null}
                <button
                  className="primary-button"
                  type="button"
                  disabled={isRunning || !selectedProfileId || !loginUrl.trim() || !urlAllowed}
                  onClick={() => void startAuth()}
                >
                  {isRunning ? 'Running...' : 'Run'}
                </button>
              </div>
            </div>
          </div>

          {authStatus === 'manual_otp_required' ? (
            <div className="manual-otp-panel">
              <label>
                Manual OTP
                <input
                  value={manualOtp}
                  inputMode="numeric"
                  onChange={(event) => setManualOtp(event.target.value)}
                  placeholder="Enter code"
                />
              </label>
              <button className="primary-button" type="button" onClick={() => void submitManualOtp()}>
                Submit OTP
              </button>
            </div>
          ) : null}

          {error ? <div className="error-banner">{error}</div> : null}
          {result?.reason ? <div className="error-banner">{result.reason}</div> : null}
          {result?.success && result.passwordUpdated ? (
            <div className="success-banner">Password reset completed and the stored profile password was updated.</div>
          ) : null}

          <div className="log-panel">
            <div className="section-heading">
              <h2>Run Log</h2>
              <button type="button" className="ghost-button" onClick={() => setLogs([])}>
                Clear
              </button>
            </div>
            {logs.length === 0 ? (
              <p className="empty-text">Run events will appear here.</p>
            ) : (
              <ol>
                {logs.map((log) => (
                  <li key={`${log.at}-${log.status}-${log.message}`}>
                    <time>{formatTime(log.at)}</time>
                    <span className={`log-status status-${log.status}`}>{statusLabel[log.status]}</span>
                    <p>{log.message}</p>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </section>
      </section>

      {settingsOpen ? (
        <div className="settings-backdrop" role="presentation" onClick={() => setSettingsOpen(false)}>
          <aside
            className="settings-drawer"
            role="dialog"
            aria-modal="true"
            aria-labelledby="settings-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="drawer-header">
              <div>
                <span>Settings</span>
                <h2 id="settings-title">Profiles</h2>
                <p>Credentials are stored in your OS keychain.</p>
              </div>
              <button
                type="button"
                className="close-button"
                aria-label="Close settings"
                onClick={() => setSettingsOpen(false)}
              >
                <svg aria-hidden="true" viewBox="0 0 24 24">
                  <path d="m6.5 6.5 11 11M17.5 6.5l-11 11" />
                </svg>
              </button>
            </div>

            <form className="profile-form" onSubmit={handleProfileSubmit}>
              <div className="section-heading">
                <h2>{isEditingProfile ? 'Edit Profile' : 'Add Profile'}</h2>
                {isEditingProfile ? (
                  <button
                    type="button"
                    className="ghost-button"
                    onClick={() => setProfileForm(emptyProfileForm)}
                  >
                    Clear
                  </button>
                ) : null}
              </div>

              <label>
                Label
                <input
                  value={profileForm.label}
                  onChange={(event) => setProfileForm({ ...profileForm, label: event.target.value })}
                  placeholder="Main ChatGPT"
                />
              </label>
              <label>
                Email
                <input
                  type="email"
                  value={profileForm.email}
                  onChange={(event) => setProfileForm({ ...profileForm, email: event.target.value })}
                  placeholder="name@example.com"
                />
              </label>
              <label>
                Password
                <input
                  type="password"
                  value={profileForm.password}
                  onChange={(event) => setProfileForm({ ...profileForm, password: event.target.value })}
                  placeholder={isEditingProfile ? 'Leave blank to keep current password' : 'ChatGPT password'}
                />
              </label>
              <button className="primary-button" type="submit">
                {isEditingProfile ? 'Save Profile' : 'Add Profile'}
              </button>
            </form>

            <div className="profile-list">
              <div className="section-heading">
                <h2>Saved Profiles</h2>
                <span>{profiles.length}</span>
              </div>
              {profiles.length === 0 ? (
                <p className="empty-text">No profiles saved yet.</p>
              ) : (
                profiles.map((profile) => (
                  <div
                    className={`profile-row ${selectedProfileId === profile.id ? 'selected' : ''}`}
                    key={profile.id}
                  >
                    <button type="button" onClick={() => setSelectedProfileId(profile.id)}>
                      <strong>{profile.label}</strong>
                      <span>{profile.email}</span>
                    </button>
                    <div className="row-actions">
                      <button type="button" onClick={() => editProfile(profile)}>
                        Edit
                      </button>
                      <button type="button" onClick={() => void deleteProfile(profile)}>
                        Delete
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </aside>
        </div>
      ) : null}
    </main>
  );
}

function formatTime(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  }).format(new Date(value));
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unexpected application error.';
}
