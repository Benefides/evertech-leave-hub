import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import { Icon } from '../components/Icon';

// /admin: password sign-in for the Leave Hub admin account (ADMIN_PASSWORD on the server).
// Staff keep signing in with Microsoft on /login.
export default function AdminLoginPage() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get<{ adminLogin?: boolean }>('/api/auth/config').then((c) => setEnabled(Boolean(c.adminLogin)));
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      await api.post('/api/auth/admin-login', { password });
      window.location.href = '/settings';
    } catch (err) {
      setError((err as Error).message);
      setPassword('');
      setBusy(false);
    }
  }

  return (
    <div className="login">
      <div className="login-panel">
        <div className="brand brand-login">
          <div className="brand-mark"><Icon name="calendarCheck" size={22} /></div>
          <div>
            <div className="brand-name">Evertech</div>
            <div className="brand-sub">Leave Hub</div>
          </div>
        </div>
        <h1>Admin sign-in</h1>
        <p className="login-lead">Settings, approval workflow, employees, managers and roles.</p>

        {error ? <div className="notice notice-error"><Icon name="alert" size={16} /><div>{error}</div></div> : null}

        {enabled === false ? (
          <p className="muted">Admin sign-in is not enabled. Set ADMIN_PASSWORD on the server (12 characters or more).</p>
        ) : enabled ? (
          <form className="admin-login" onSubmit={submit}>
            <label className="field">
              <span className="field-label">Admin password</span>
              <input type="password" autoComplete="current-password" autoFocus required
                value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
            <button className="btn btn-primary" type="submit" disabled={busy || !password}>
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
          </form>
        ) : null}

        <p className="muted admin-login-foot">Staff: <a href="/login">sign in with Microsoft</a>.</p>
      </div>
      <div className="login-art" aria-hidden="true">
        <div className="art-card art-1"><span>Approval chain</span><strong>4</strong><em>stages</em></div>
        <div className="art-card art-2"><span>Managers</span><strong>HOD</strong><em>per employee</em></div>
        <div className="art-card art-3"><span>Leave rules</span><strong>UAE</strong><em>defaults, all editable</em></div>
      </div>
    </div>
  );
}
