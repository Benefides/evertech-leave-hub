import { useEffect, useState } from 'react';
import { api, qs } from '../api';
import { useApp } from '../App';
import type { Balance } from '../types';
import { Empty, Spinner } from '../components/ui';
import { Icon } from '../components/Icon';
import { fmtDate, fmtNum, todayISO } from '../format';

interface Row {
  employee: { id: number; name: string; code: string; department: string | null; joinDate: string };
  inProbation: boolean; probationEnds: string; balances: Balance[];
}

export default function BalancesTab() {
  const { me } = useApp();
  const [asOf, setAsOf] = useState(todayISO());
  const [q, setQ] = useState('');
  const [mine, setMine] = useState<Row | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [year, setYear] = useState('');
  const showTeam = me.seesAll || me.hasTeam;

  useEffect(() => {
    api.get<{ rows: Row[]; leaveYear: string }>(`/api/balances${qs({ scope: 'mine', asOf })}`).then((d) => { setMine(d.rows[0] ?? null); setYear(d.leaveYear); });
  }, [asOf]);
  useEffect(() => {
    if (!showTeam) return;
    const t = setTimeout(() => {
      api.get<{ rows: Row[] }>(`/api/balances${qs({ asOf, q })}`).then((d) => setRows(d.rows.filter((r) => r.employee.id !== me.id)));
    }, q ? 250 : 0);
    return () => clearTimeout(t);
  }, [asOf, q, showTeam, me.id]);

  const csv = () => {
    if (!rows) return;
    const types = rows[0]?.balances.map((b) => b.code) ?? [];
    const head = ['Code', 'Employee', 'Department', 'On probation', ...types.flatMap((c) => [`${c} entitlement`, `${c} used`, `${c} pending`, `${c} available`])];
    const lines = [head.join(',')];
    for (const r of rows) {
      const cells = [r.employee.code, r.employee.name, r.employee.department ?? '', r.inProbation ? 'Yes' : 'No'];
      for (const c of types) {
        const b = r.balances.find((x) => x.code === c);
        cells.push(...[b?.entitlement, b?.used, b?.pending, b?.available].map((v) => (v == null ? '' : String(v))));
      }
      lines.push(cells.map((c) => (/[",]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(','));
    }
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `leave-balances-${asOf}.csv`;
    a.click();
  };

  const main = (code: string) => mine?.balances.find((b) => b.code === code);
  const al = main('AL');

  return (
    <div className="tab-body">
      <div className="filters">
        <label className="date-filter"><span>Balance as on</span><input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value || todayISO())} /></label>
        <span className="muted">Leave year {year}</span>
      </div>

      <h3 className="section-title">Your balance</h3>
      {!mine ? <Spinner /> : (
        <>
          {mine.inProbation ? <p className="muted">On probation until {fmtDate(mine.probationEnds)}. Annual and sick leave are unpaid until then.</p> : null}
          <div className="bal-cards">
            {al ? (
              <div className="bal-card bal-hero">
                <div className="bal-name"><span className="dot" style={{ background: al.color }} /> {al.name}</div>
                <div className="bal-big">{fmtNum(al.available)}<span> days available</span></div>
                <div className="bar"><span style={{ width: `${al.fullYear ? Math.min(100, ((al.used + al.pending) / al.fullYear) * 100) : 0}%` }} /></div>
                <dl>
                  <div><dt>Brought forward</dt><dd>{fmtNum(al.openingBalance)}</dd></div>
                  <div><dt>Earned so far</dt><dd>{fmtNum(al.entitlement)}</dd></div>
                  <div><dt>Full year</dt><dd>{fmtNum(al.fullYear)}</dd></div>
                  <div><dt>Used</dt><dd>{fmtNum(al.used)}</dd></div>
                  <div><dt>Pending</dt><dd>{fmtNum(al.pending)}</dd></div>
                  <div><dt>Unpaid days</dt><dd>{fmtNum(al.unpaid)}</dd></div>
                </dl>
              </div>
            ) : null}
            {mine.balances.filter((b) => b.code !== 'AL').map((b) => (
              <div className="bal-card" key={b.code}>
                <div className="bal-name"><span className="dot" style={{ background: b.color }} /> {b.name}</div>
                <div className="bal-mid">
                  {b.available != null ? <>{fmtNum(b.available)}<span> of {fmtNum(b.entitlement)} left</span></> : <>{fmtNum(b.used)}<span> days taken</span></>}
                </div>
                <div className="bal-foot">
                  {b.available != null ? `Used ${fmtNum(b.used)}` : 'No yearly cap'}
                  {b.pending ? ` · Pending ${fmtNum(b.pending)}` : ''}
                  {b.note ? ` · ${b.note}` : ''}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {showTeam ? (
        <>
          <div className="section-head">
            <h3 className="section-title">{me.seesAll ? 'All employees' : 'Your team'}</h3>
            <div className="section-tools">
              <div className="input-icon"><Icon name="search" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or employee no." /></div>
              <button className="btn btn-outline" onClick={csv} disabled={!rows?.length}><Icon name="download" /> Export CSV</button>
            </div>
          </div>
          <div className="card table-card">
            {rows == null ? <div className="pad"><Spinner /></div> : rows.length === 0 ? <Empty icon="users" title="No employees found" /> : (
              <div className="table-scroll">
                <table className="table bal-table">
                  <thead>
                    <tr>
                      <th>Employee</th>
                      <th className="num">AL earned</th>
                      <th className="num">AL used</th>
                      <th className="num">AL pending</th>
                      <th className="num">AL available</th>
                      <th className="num">SL used</th>
                      <th className="num">Other leave</th>
                      <th className="num">Unpaid days</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => {
                      const a = r.balances.find((b) => b.code === 'AL');
                      const s = r.balances.find((b) => b.code === 'SL');
                      const other = r.balances.filter((b) => !['AL', 'SL'].includes(b.code)).reduce((x, b) => x + b.used, 0);
                      const unpaid = r.balances.reduce((x, b) => x + b.unpaid, 0);
                      return (
                        <tr key={r.employee.id}>
                          <td><strong>{r.employee.name}</strong><div className="sub">{r.employee.code}{r.employee.department ? ` · ${r.employee.department}` : ''}{r.inProbation ? ' · on probation' : ''}</div></td>
                          <td className="num">{fmtNum(a?.entitlement)}</td>
                          <td className="num">{fmtNum(a?.used)}</td>
                          <td className="num">{fmtNum(a?.pending)}</td>
                          <td className={`num strong ${a && (a.available ?? 0) < 0 ? 'lop' : ''}`}>{fmtNum(a?.available)}</td>
                          <td className="num">{fmtNum(s?.used)} <span className="muted">/ 90</span></td>
                          <td className="num">{fmtNum(other)}</td>
                          <td className={`num ${unpaid > 0 ? 'lop' : ''}`}>{fmtNum(unpaid)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
