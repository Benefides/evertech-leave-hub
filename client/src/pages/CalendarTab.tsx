import { useEffect, useMemo, useState } from 'react';
import { api, qs } from '../api';
import { Icon } from '../components/Icon';
import { Spinner } from '../components/ui';
import { DAY_NAMES, MONTH_NAMES, todayISO } from '../format';

interface Entry {
  id: number | null; employee: string; employeeId: number; department: string | null;
  startDate: string; endDate: string; halfDay: string; status: 'APPROVED' | 'PENDING'; leaveType: string; color: string;
}
interface CalData {
  month: string; entries: Entry[]; holidays: Array<{ date: string; name: string; tentative: boolean }>;
  departments: string[]; weekendDays: number[];
}

const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

export default function CalendarTab({ onOpen }: { onOpen: (id: number) => void }) {
  const [month, setMonth] = useState(todayISO().slice(0, 7));
  const [dept, setDept] = useState('');
  const [data, setData] = useState<CalData | null>(null);

  useEffect(() => {
    setData(null);
    api.get<CalData>(`/api/calendar${qs({ month, department: dept })}`).then(setData);
  }, [month, dept]);

  const [y, m] = month.split('-').map(Number);
  const shift = (n: number) => {
    const d = new Date(Date.UTC(y, m - 1 + n, 1));
    setMonth(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  };

  // Weeks start on Monday
  const cells = useMemo(() => {
    const first = new Date(Date.UTC(y, m - 1, 1));
    const daysIn = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const lead = (first.getUTCDay() + 6) % 7;
    const out: Array<string | null> = Array(lead).fill(null);
    for (let d = 1; d <= daysIn; d++) out.push(iso(y, m - 1, d));
    while (out.length % 7) out.push(null);
    return out;
  }, [y, m]);

  const today = todayISO();
  const order = [1, 2, 3, 4, 5, 6, 0];
  const onLeaveThisMonth = new Set(data?.entries.map((e) => e.employeeId)).size;

  return (
    <div className="tab-body">
      <div className="cal-toolbar">
        <div className="cal-nav">
          <button className="icon-btn" onClick={() => shift(-1)} aria-label="Previous month"><Icon name="chevronLeft" /></button>
          <h3>{MONTH_NAMES[m - 1]} {y}</h3>
          <button className="icon-btn" onClick={() => shift(1)} aria-label="Next month"><Icon name="chevronRight" /></button>
          <button className="btn btn-sm btn-ghost" onClick={() => setMonth(todayISO().slice(0, 7))}>Today</button>
        </div>
        <div className="cal-right">
          {data ? <span className="muted">{onLeaveThisMonth} {onLeaveThisMonth === 1 ? 'person' : 'people'} off this month</span> : null}
          <select value={dept} onChange={(e) => setDept(e.target.value)} aria-label="Department">
            <option value="">All departments</option>
            {data?.departments.map((d) => <option key={d}>{d}</option>)}
          </select>
        </div>
      </div>

      <div className="legend">
        <span><i className="lg lg-approved" /> Approved</span>
        <span><i className="lg lg-pending" /> Pending</span>
        <span><i className="lg lg-holiday" /> Public holiday</span>
        <span><i className="lg lg-weekend" /> Weekend</span>
      </div>

      {!data ? <Spinner /> : (
        <div className="calendar">
          {order.map((d) => <div key={d} className="cal-dow">{DAY_NAMES[d]}</div>)}
          {cells.map((date, i) => {
            if (!date) return <div key={i} className="cal-cell cal-empty" />;
            const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
            const hol = data.holidays.find((h) => h.date === date);
            const weekend = data.weekendDays.includes(dow);
            const entries = data.entries.filter((e) => e.startDate <= date && e.endDate >= date);
            return (
              <div key={date} className={`cal-cell ${weekend ? 'cal-weekend' : ''} ${hol ? 'cal-holiday' : ''} ${date === today ? 'cal-today' : ''}`}>
                <div className="cal-date">{Number(date.slice(8))}</div>
                {hol ? <div className="cal-hol" title={hol.tentative ? 'Expected date, subject to moon sighting' : ''}>{hol.name}{hol.tentative ? '*' : ''}</div> : null}
                {!weekend && !hol ? entries.slice(0, 4).map((e, k) => (
                  <button key={k} className={`cal-pill ${e.status === 'PENDING' ? 'pending' : ''}`} style={{ ['--c' as string]: e.color }}
                    title={`${e.employee} · ${e.leaveType}${e.status === 'PENDING' ? ' (pending)' : ''}`}
                    onClick={() => e.id && onOpen(e.id)} disabled={!e.id}>
                    {e.employee.split(' ')[0]}{e.halfDay !== 'NONE' ? ' ½' : ''}
                  </button>
                )) : null}
                {!weekend && !hol && entries.length > 4 ? <div className="cal-more">+{entries.length - 4} more</div> : null}
              </div>
            );
          })}
        </div>
      )}
      <p className="foot-note">* Islamic holidays are expected dates until confirmed by moon sighting.</p>
    </div>
  );
}
