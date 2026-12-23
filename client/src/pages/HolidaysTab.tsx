import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { useApp } from '../App';
import type { Holiday } from '../types';
import { Empty, Notice, Spinner } from '../components/ui';
import { Icon } from '../components/Icon';
import { fmtDate, todayISO } from '../format';

export default function HolidaysTab() {
  const { me } = useApp();
  const thisYear = Number(todayISO().slice(0, 4));
  const [year, setYear] = useState(thisYear + (todayISO().slice(5, 7) === '12' ? 1 : 0));
  const [rows, setRows] = useState<Holiday[] | null>(null);
  const [form, setForm] = useState({ date: '', endDate: '', name: '', tentative: false });
  const [error, setError] = useState('');

  const load = useCallback(() => { setRows(null); api.get<Holiday[]>(`/api/holidays?year=${year}`).then(setRows); }, [year]);
  useEffect(load, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault(); setError('');
    try {
      await api.post('/api/holidays', { ...form, endDate: form.endDate || undefined });
      setForm({ date: '', endDate: '', name: '', tentative: false });
      load();
    } catch (err) { setError((err as Error).message); }
  }
  async function confirm(h: Holiday) { await api.patch(`/api/holidays/${h.id}`, { tentative: !h.tentative }); load(); }
  async function remove(h: Holiday) {
    if (!window.confirm(`Remove ${h.name} on ${fmtDate(h.date)}? Leave already applied for is not recounted.`)) return;
    await api.del(`/api/holidays/${h.id}`); load();
  }

  const today = todayISO();
  const days = rows?.length ?? 0;

  return (
    <div className="tab-body">
      <div className="cal-toolbar">
        <div className="cal-nav">
          <button className="icon-btn" onClick={() => setYear(year - 1)} aria-label="Previous year"><Icon name="chevronLeft" /></button>
          <h3>UAE public holidays {year}</h3>
          <button className="icon-btn" onClick={() => setYear(year + 1)} aria-label="Next year"><Icon name="chevronRight" /></button>
        </div>
        <span className="muted">{days} day{days === 1 ? '' : 's'} off</span>
      </div>

      {me.canManagePeople ? (
        <form className="card holiday-form" onSubmit={add}>
          <input type="date" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} aria-label="First day" />
          <input type="date" value={form.endDate} min={form.date} onChange={(e) => setForm({ ...form, endDate: e.target.value })} aria-label="Last day (optional)" title="Last day (optional)" />
          <input required placeholder="Holiday name, e.g. Eid Al Fitr" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <label className="check"><input type="checkbox" checked={form.tentative} onChange={(e) => setForm({ ...form, tentative: e.target.checked })} /> Expected date</label>
          <button className="btn btn-primary"><Icon name="plus" /> Add</button>
        </form>
      ) : null}
      {error ? <Notice kind="error">{error}</Notice> : null}

      <div className="card table-card">
        {rows == null ? <div className="pad"><Spinner /></div> : rows.length === 0 ? (
          <Empty icon="party" title={`No holidays entered for ${year}`} text={me.canManagePeople ? 'Add them above once the Cabinet announces the list.' : 'HR will add them once announced.'} />
        ) : (
          <table className="table">
            <thead><tr><th>Date</th><th>Holiday</th><th>Status</th>{me.canManagePeople ? <th /> : null}</tr></thead>
            <tbody>
              {rows.map((h) => (
                <tr key={h.id} className={h.date < today ? 'row-past' : ''}>
                  <td>{fmtDate(h.date, true)}</td>
                  <td><strong>{h.name}</strong></td>
                  <td>{h.tentative ? <span className="badge badge-pending">Expected (moon sighting)</span> : <span className="badge badge-approved">Confirmed</span>}</td>
                  {me.canManagePeople ? (
                    <td className="row-tools">
                      <button className="btn btn-sm btn-ghost" onClick={() => confirm(h)}>{h.tentative ? 'Mark confirmed' : 'Mark expected'}</button>
                      <button className="icon-btn" onClick={() => remove(h)} aria-label={`Remove ${h.name}`}><Icon name="trash" size={16} /></button>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <p className="foot-note">Holidays on weekdays are skipped when counting working-day leave. If a date moves after leave is applied for, HR can adjust the request's split.</p>
    </div>
  );
}
