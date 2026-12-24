import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { BrowserRouter, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api, ApiError } from './api';
import type { LeaveType, Me } from './types';
import { Icon } from './components/Icon';
import { Spinner } from './components/ui';
import { ROLE_LABEL } from './format';
import LoginPage from './pages/Login';
import LeavePage from './pages/Leave';
import EmployeesPage from './pages/Employees';
import SettingsPage from './pages/Settings';
import AdminLoginPage from './pages/AdminLogin';

interface AppCtx {
  me: Me;
  leaveTypes: LeaveType[];
  refreshMe: () => Promise<void>;
}
const Ctx = createContext<AppCtx | null>(null);
export const useApp = () => useContext(Ctx)!;

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/admin" element={<AdminLoginPage />} />
        <Route path="/*" element={<Authed />} />
      </Routes>
    </BrowserRouter>
  );
}

function Authed() {
  const [me, setMe] = useState<Me | null>(null);
  const [leaveTypes, setLeaveTypes] = useState<LeaveType[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'signedOut' | 'error'>('loading');
  const [err, setErr] = useState('');

  const refreshMe = useCallback(async () => {
    try {
      const [m, t] = await Promise.all([api.get<Me>('/api/me'), api.get<LeaveType[]>('/api/leave-types')]);
      setMe(m);
      setLeaveTypes(t);
      setState('ready');
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setState('signedOut');
      else { setErr((e as Error).message); setState('error'); }
    }
  }, []);

  useEffect(() => { refreshMe(); }, [refreshMe]);

  if (state === 'loading') return <div className="center-screen"><Spinner /></div>;
  if (state === 'signedOut') return <Navigate to="/login" replace />;
  if (state === 'error' || !me) return <div className="center-screen"><p>Could not load Leave Hub: {err}</p></div>;

  return (
    <Ctx.Provider value={{ me, leaveTypes, refreshMe }}>
      <Shell>
        <Routes>
          <Route path="/leave" element={<LeavePage />} />
          {me.canManagePeople || me.seesAll ? <Route path="/employees" element={<EmployeesPage />} /> : null}
          {me.canManageSetup ? <Route path="/settings" element={<SettingsPage />} /> : null}
          <Route path="*" element={<Navigate to={me.isSystemAdmin ? '/settings' : '/leave'} replace />} />
        </Routes>
      </Shell>
    </Ctx.Provider>
  );
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
}

function Shell({ children }: { children: ReactNode }) {
  const { me } = useApp();
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const loc = useLocation();
  const nav = useNavigate();
  useEffect(() => { setOpen(false); setMenu(false); }, [loc.pathname, loc.search]);

  const crumbs: Record<string, [string, string]> = {
    '/leave': ['Leave & Time', 'Leave & benefits'],
    '/employees': ['People', 'Employees'],
    '/settings': ['Setup', 'Leave settings'],
  };
  const [section, page] = crumbs[loc.pathname] ?? ['Leave & Time', 'Leave'];

  async function logout() {
    await api.post('/api/auth/logout');
    nav('/login');
    window.location.reload();
  }

  return (
    <div className={`shell ${open ? 'nav-open' : ''}`}>
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark"><Icon name="calendarCheck" size={20} /></div>
          <div>
            <div className="brand-name">{me.settings.companyName}</div>
            <div className="brand-sub">Leave Hub</div>
          </div>
        </div>

        <nav className="nav">
          <div className="nav-group">
            <div className="nav-parent"><Icon name="clock" /> Leave &amp; Time <Icon name="chevronDown" size={16} className="nav-caret" /></div>
            <div className="nav-children">
              <NavLink to="/leave" className="nav-item"><Icon name="calendarCheck" /> Leave
                {me.waitingForMe > 0 ? <span className="nav-count">{me.waitingForMe}</span> : null}
              </NavLink>
              <span className="nav-item nav-soon" title="Planned for phase 2"><Icon name="clock" /> Attendance <em>Soon</em></span>
              <span className="nav-item nav-soon" title="Planned for phase 2"><Icon name="calendar" /> Shifts <em>Soon</em></span>
              <span className="nav-item nav-soon" title="Planned for phase 2"><Icon name="clock" /> Overtime <em>Soon</em></span>
            </div>
          </div>
          {me.canManagePeople || me.seesAll ? (
            <>
              <div className="nav-section">People</div>
              <NavLink to="/employees" className="nav-item nav-top"><Icon name="users" /> Employees</NavLink>
            </>
          ) : null}
          {me.canManageSetup ? (
            <>
              <div className="nav-section">Setup</div>
              <NavLink to="/settings" className="nav-item nav-top"><Icon name="settings" /> Leave settings</NavLink>
            </>
          ) : null}
        </nav>

        <div className="sidebar-foot">
          <button className="user-card" onClick={() => setMenu((m) => !m)} aria-expanded={menu}>
            <span className="avatar">{initials(me.name)}</span>
            <span className="user-text">
              <span className="user-name">{me.name}</span>
              <span className="user-mail">{me.email}</span>
            </span>
            <Icon name="chevronDown" size={16} />
          </button>
          {menu ? (
            <div className="user-menu">
              <div className="user-menu-meta">
                <div>{me.designation ?? 'Employee'} · {me.code}</div>
                <div className="roles">{me.roles.filter((r) => r !== 'EMPLOYEE').map((r) => ROLE_LABEL[r]).join(', ') || 'Employee'}</div>
              </div>
              <button onClick={logout}><Icon name="logout" size={16} /> Sign out</button>
            </div>
          ) : null}
        </div>
      </aside>
      <div className="scrim" onClick={() => setOpen(false)} />

      <main className="main">
        <header className="topbar">
          <button className="icon-btn menu-btn" onClick={() => setOpen(true)} aria-label="Open menu"><Icon name="menu" /></button>
          <nav className="crumbs" aria-label="Breadcrumb">
            <span>{section}</span><span className="sep">/</span><strong>{page}</strong>
          </nav>
          <div className="topbar-right">
            <form className="global-search" onSubmit={(e) => {
              e.preventDefault();
              const q = new FormData(e.currentTarget).get('q');
              nav(`/leave?q=${encodeURIComponent(String(q ?? ''))}`);
            }}>
              <Icon name="search" />
              <input name="q" placeholder="Search requests" aria-label="Search requests" />
            </form>
            <button className="bell" onClick={() => nav('/leave?waiting=1')} aria-label={`${me.waitingForMe} requests waiting for you`}>
              <Icon name="bell" />
              {me.waitingForMe > 0 ? <span className="bell-dot">{me.waitingForMe}</span> : null}
            </button>
          </div>
        </header>
        <div className="content">{children}</div>
      </main>
    </div>
  );
}
