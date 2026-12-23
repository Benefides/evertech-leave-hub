import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { Icon } from '../components/Icon';
import { ROLE_LABEL } from '../format';

interface DevUser { id: number; name: string; code: string; roles: string[]; designation: string | null }

export default function LoginPage() {
  const [params] = useSearchParams();
  const [config, setConfig] = useState<{ entra: boolean; devLogin: boolean } | null>(null);
  const [users, setUsers] = useState<DevUser[]>([]);
  const error = params.get('error');

  useEffect(() => {
    api.get<{ entra: boolean; devLogin: boolean }>('/api/auth/config').then((c) => {
      setConfig(c);
      if (c.devLogin) api.get<DevUser[]>('/api/auth/dev-users').then(setUsers);
    });
  }, []);

  async function devLogin(id: number) {
    await api.post('/api/auth/dev-login', { employeeId: id });
    window.location.href = '/leave';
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
        <h1>Leave &amp; benefits</h1>
        <p className="login-lead">Apply for leave, check your balance and approve your team's requests.</p>
        {error ? <div className="notice notice-error"><Icon name="alert" size={16} /><div>{error}</div></div> : null}

        {config?.entra ? (
          <a className="btn btn-ms" href="/auth/login">
            <svg width="18" height="18" viewBox="0 0 21 21" aria-hidden="true"><rect x="1" y="1" width="9" height="9" fill="#f25022"/><rect x="11" y="1" width="9" height="9" fill="#7fba00"/><rect x="1" y="11" width="9" height="9" fill="#00a4ef"/><rect x="11" y="11" width="9" height="9" fill="#ffb900"/></svg>
            Sign in with Microsoft
          </a>
        ) : config && !config.devLogin ? (
          <p className="muted">Microsoft sign-in has not been set up yet. Ask your administrator.</p>
        ) : null}

        {config?.devLogin ? (
          <div className="dev-login">
            <div className="dev-head">
              <span className="dev-tag">Test mode</span>
              Sign in as any employee. This list is switched off in production.
            </div>
            <ul>
              {users.map((u) => (
                <li key={u.id}>
                  <button onClick={() => devLogin(u.id)}>
                    <span className="dl-name">{u.name}</span>
                    <span className="dl-meta">{u.code} · {u.designation ?? ''}</span>
                    <span className="dl-roles">{u.roles.filter((r) => r !== 'EMPLOYEE').map((r) => ROLE_LABEL[r]).join(', ')}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
      <div className="login-art" aria-hidden="true">
        <div className="art-card art-1"><span>Annual Leave</span><strong>18.5</strong><em>days available</em></div>
        <div className="art-card art-2"><span>Waiting for you</span><strong>3</strong><em>requests</em></div>
        <div className="art-card art-3"><span>Next holiday</span><strong>Eid Al Fitr</strong><em>expected March</em></div>
      </div>
    </div>
  );
}
