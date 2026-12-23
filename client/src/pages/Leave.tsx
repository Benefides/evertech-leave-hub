import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, qs } from '../api';
import { useApp } from '../App';
import type { LeaveRequest, Stats } from '../types';
import { Icon } from '../components/Icon';
import { Empty, Spinner, StatusBadge, TypeChip } from '../components/ui';
import { fmtDate, fmtRange } from '../format';
import ApplyModal from './ApplyModal';
import RequestDrawer from './RequestDrawer';
import BalancesTab from './BalancesTab';
import CalendarTab from './CalendarTab';
import HolidaysTab from './HolidaysTab';

type Tab = 'requests' | 'balances' | 'calendar' | 'holidays';
type Scope = 'mine' | 'team' | 'all';

const TABS: Array<{ id: Tab; label: string; icon: string }> = [
  { id: 'requests', label: 'Leave requests', icon: 'calendarCheck' },
  { id: 'balances', label: 'Balances', icon: 'scale' },
  { id: 'calendar', label: 'Calendar', icon: 'calendar' },
  { id: 'holidays', label: 'Holidays', icon: 'party' },
];

export default function LeavePage() {
  const { me, leaveTypes, refreshMe } = useApp();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'requests';
  const defaultScope: Scope = me.seesAll ? 'all' : me.hasTeam ? 'team' : 'mine';
  const scope = (params.get('scope') as Scope) || defaultScope;
  const waiting = params.get('waiting') === '1';
  const openId = params.get('request');

  const [q, setQ] = useState(params.get('q') ?? '');
  const [typeId, setTypeId] = useState('');
  const [status, setStatus] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [rows, setRows] = useState<LeaveRequest[] | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [applying, setApplying] = useState(false);

  useEffect(() => { setQ(params.get('q') ?? ''); }, [params]);

  const setParam = (k: string, v: string | null) => {
    const next = new URLSearchParams(params);
    if (v == null || v === '') next.delete(k); else next.set(k, v);
    setParams(next, { replace: k !== 'request' });
  };

  const filterQs = useMemo(() => ({
    scope: scope === 'all' ? undefined : scope, q, leaveTypeId: typeId, from, to, waiting: waiting ? 1 : undefined,
  }), [scope, q, typeId, from, to, waiting]);

  const load = useCallback(async () => {
    const [r, s] = await Promise.all([
      api.get<LeaveRequest[]>(`/api/requests${qs({ ...filterQs, status })}`),
      api.get<Stats>(`/api/requests/stats${qs(filterQs)}`),
    ]);
    setRows(r);
    setStats(s);
  }, [filterQs, status]);

  useEffect(() => {
    const t = setTimeout(load, q ? 250 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  const afterChange = async () => { await Promise.all([load(), refreshMe()]); };

  const scopes: Array<[Scope, string]> = [['mine', 'My requests']];
  if (me.hasTeam) scopes.push(['team', 'My team']);
  if (me.seesAll) scopes.push(['all', 'Everyone']);

  const exportHref = `/api/requests/export.csv${qs({ ...filterQs, status })}`;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="display">Leave &amp; benefits</h1>
          <div className="page-sub"><span className="flag" aria-hidden="true" /> United Arab Emirates · Leave year {me.settings.leaveYear}</div>
        </div>
        <button className="btn btn-primary" onClick={() => setApplying(true)}><Icon name="plus" /> Apply for leave</button>
      </div>

      {me.isApprover ? (
        me.waitingForMe > 0 ? (
          <button className="banner banner-action" onClick={() => { setParams({ tab: 'requests', waiting: '1' }); }}>
            <div>
              <h3>{me.waitingForMe} leave request{me.waitingForMe === 1 ? ' is' : 's are'} waiting for you.</h3>
              <p>Open {me.waitingForMe === 1 ? 'it' : 'them'} to check the balance and approve or reject.</p>
            </div>
            <span className="banner-cta">Review <Icon name="chevronRight" size={16} /></span>
          </button>
        ) : (
          <div className="banner">
            <h3>No leave request is waiting for you.</h3>
            <p>New requests appear here as soon as someone asks for time off.</p>
          </div>
        )
      ) : (
        <div className="banner">
          <h3>{me.inProbation ? `You are on probation until ${fmtDate(me.probationEnds)}.` : 'Planning time off?'}</h3>
          <p>{me.inProbation
            ? 'Paid annual and sick leave start after probation. You can still apply; HR will mark the days as unpaid.'
            : 'Check your balance in the Balances tab, then apply. Your head of department is notified straight away.'}</p>
        </div>
      )}

      <section className="stats" aria-label="Request totals">
        <StatCard label="Total requests" value={stats?.total} onClick={() => setStatus('')} active={status === ''} />
        <StatCard label="Pending approval" value={stats?.pending} onClick={() => setStatus('PENDING')} active={status === 'PENDING'} />
        <StatCard label="Approved" value={stats?.approved} onClick={() => setStatus('APPROVED')} active={status === 'APPROVED'} />
        <StatCard label="Rejected" value={stats?.rejected} onClick={() => setStatus('REJECTED')} active={status === 'REJECTED'} />
        <StatCard label="Cancelled" value={stats?.cancelled} onClick={() => setStatus('CANCELLED')} active={status === 'CANCELLED'} />
        <StatCard label="On leave today" value={stats?.onLeaveToday} muted />
      </section>

      <div className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={`tab ${tab === t.id ? 'active' : ''}`}
            onClick={() => setParam('tab', t.id === 'requests' ? null : t.id)}>
            <Icon name={t.icon} /> {t.label}
          </button>
        ))}
      </div>

      {tab === 'requests' ? (
        <>
          {scopes.length > 1 || waiting ? (
            <div className="scope-row">
              <div className="segmented">
                {scopes.map(([id, label]) => (
                  <button key={id} className={!waiting && scope === id ? 'on' : ''} onClick={() => {
                    const next = new URLSearchParams(params); next.delete('waiting'); next.set('scope', id); setParams(next);
                  }}>{label}</button>
                ))}
                {me.isApprover ? (
                  <button className={waiting ? 'on' : ''} onClick={() => setParam('waiting', waiting ? null : '1')}>
                    Waiting for me{me.waitingForMe ? ` (${me.waitingForMe})` : ''}
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}

          <div className="filters">
            <div className="input-icon grow">
              <Icon name="search" />
              <input value={q} onChange={(e) => { setQ(e.target.value); }} placeholder="Search by name, employee number or request no." aria-label="Search" />
            </div>
            <select value={typeId} onChange={(e) => setTypeId(e.target.value)} aria-label="Leave type">
              <option value="">All leave types</option>
              {leaveTypes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <label className="date-filter"><span>From</span><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
            <label className="date-filter"><span>To</span><input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
            <a className="btn btn-outline" href={exportHref}><Icon name="download" /> Export CSV</a>
          </div>

          <div className="count-line">
            {rows ? `${rows.length} request${rows.length === 1 ? '' : 's'}` : ''}
            {status ? <button className="link" onClick={() => setStatus('')}>Clear status filter</button> : null}
          </div>

          <div className="card table-card">
            {rows == null ? <div className="pad"><Spinner /></div> : rows.length === 0 ? (
              <Empty title={waiting ? 'Nothing waiting for you' : 'No leave requests'}
                text={waiting ? 'You are all caught up.' : 'Requests matching these filters will show here.'}
                action={!waiting ? <button className="btn btn-primary" onClick={() => setApplying(true)}><Icon name="plus" /> Apply for leave</button> : undefined} />
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>Request</th>
                    <th>Employee</th>
                    <th>Leave type</th>
                    <th>Dates</th>
                    <th className="num">Days</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} onClick={() => setParam('request', String(r.id))} tabIndex={0}
                      onKeyDown={(e) => e.key === 'Enter' && setParam('request', String(r.id))}
                      className={r.can.act ? 'row-action' : ''}>
                      <td><span className="mono">{r.number}</span><div className="sub">{fmtDate(r.createdAt)}</div></td>
                      <td><strong>{r.employee.name}</strong><div className="sub">{r.employee.code}{r.employee.department ? ` · ${r.employee.department}` : ''}</div></td>
                      <td><TypeChip name={r.leaveType.name} color={r.leaveType.color} /></td>
                      <td>{fmtRange(r.startDate, r.endDate)}{r.halfDay !== 'NONE' ? <div className="sub">{r.halfDay === 'FIRST_HALF' ? 'First half' : 'Second half'}</div> : null}</td>
                      <td className="num">{r.days}{r.unpaidDays > 0 ? <div className="sub lop">{r.unpaidDays} LOP</div> : null}</td>
                      <td>
                        <StatusBadge status={r.status} stage={r.currentStageLabel} />
                        {r.can.act ? <div className="sub act-hint">Your approval</div> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      ) : null}

      {tab === 'balances' ? <BalancesTab /> : null}
      {tab === 'calendar' ? <CalendarTab onOpen={(id) => setParam('request', String(id))} /> : null}
      {tab === 'holidays' ? <HolidaysTab /> : null}

      {applying ? (
        <ApplyModal onClose={() => setApplying(false)} onCreated={async (r) => {
          setApplying(false);
          await afterChange();
          setParam('request', String(r.id));
        }} />
      ) : null}
      {openId ? (
        <RequestDrawer id={Number(openId)} onClose={() => setParam('request', null)} onChanged={afterChange} />
      ) : null}
      <p className="foot-note">Day counts skip weekends and UAE public holidays where the leave type counts working days.</p>
    </div>
  );
}

function StatCard({ label, value, onClick, active, muted }: { label: string; value?: number; onClick?: () => void; active?: boolean; muted?: boolean }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag className={`stat ${active ? 'stat-active' : ''} ${muted ? 'stat-muted' : ''}`} onClick={onClick}>
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value ?? '–'}</span>
    </Tag>
  );
}
