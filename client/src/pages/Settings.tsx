import { useEffect, useState } from 'react';
import { api } from '../api';
import { useApp } from '../App';
import type { LeaveType, Settings, Stage } from '../types';
import { Field, Notice, Spinner } from '../components/ui';
import { DAY_NAMES, MONTH_NAMES } from '../format';

const STAGES: Stage[] = ['HOD', 'HR', 'HR_MANAGER', 'GM'];

const STAGE_WHO: Record<Stage, string> = {
  HOD: "The employee's manager",
  HR: 'Anyone with the HR role',
  HR_MANAGER: 'Anyone with the HR Manager role',
  GM: 'Anyone with the GM role',
};

/** Copy of list with item i moved one place up (-1) or down (+1). */
function move<T>(list: T[], i: number, by: -1 | 1): T[] {
  const out = [...list];
  [out[i], out[i + by]] = [out[i + by], out[i]];
  return out;
}

export default function SettingsPage() {
  const { refreshMe } = useApp();
  const [s, setS] = useState<Settings | null>(null);
  const [types, setTypes] = useState<LeaveType[] | null>(null);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => {
    api.get<Settings>('/api/settings').then(setS);
    api.get<LeaveType[]>('/api/leave-types?all=1').then(setTypes);
  }, []);

  if (!s || !types) return <div className="page"><Spinner /></div>;
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS({ ...s, [k]: v });

  async function save() {
    setMsg(null);
    try {
      const { stageLabels: _ignored, ...body } = s!;
      void _ignored;
      await api.put('/api/settings', body);
      await refreshMe();
      setMsg({ kind: 'ok', text: 'Settings saved.' });
    } catch (e) { setMsg({ kind: 'error', text: (e as Error).message }); }
  }

  async function saveType(t: LeaveType, patch: Partial<LeaveType>) {
    try {
      const updated = await api.patch<LeaveType>(`/api/leave-types/${t.id}`, patch);
      setTypes(types!.map((x) => (x.id === t.id ? updated : x)));
      await refreshMe();
    } catch (e) { setMsg({ kind: 'error', text: (e as Error).message }); }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="display">Leave settings</h1>
          <div className="page-sub">Rules apply to new requests. Requests already submitted keep their day count and split.</div>
        </div>
        <button className="btn btn-primary" onClick={save}>Save settings</button>
      </div>
      {msg ? <Notice kind={msg.kind}>{msg.text}</Notice> : null}

      <div className="card settings-card">
        <h3>Company</h3>
        <div className="form-grid">
          <Field label="Company name"><input value={s.companyName} onChange={(e) => set('companyName', e.target.value)} /></Field>
          <Field label="Leave year starts">
            <select value={s.leaveYearStartMonth} onChange={(e) => set('leaveYearStartMonth', Number(e.target.value))}>
              {MONTH_NAMES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </select>
          </Field>
          <div className="field span2">
            <span className="field-label">Weekend</span>
            <div className="role-picks">
              {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                <label key={d} className={`role-pick ${s.weekendDays.includes(d) ? 'on' : ''}`}>
                  <input type="checkbox" checked={s.weekendDays.includes(d)} onChange={() => set('weekendDays', s.weekendDays.includes(d) ? s.weekendDays.filter((x) => x !== d) : [...s.weekendDays, d])} />
                  {DAY_NAMES[d]}
                </label>
              ))}
            </div>
          </div>
          <Field label="Probation (months)"><input type="number" min={0} max={12} value={s.probationMonths} onChange={(e) => set('probationMonths', Number(e.target.value))} /></Field>
          <Field label="Annual leave notice (days)" hint="Shorter notice shows a warning only"><input type="number" min={0} value={s.alNoticeDays} onChange={(e) => set('alNoticeDays', Number(e.target.value))} /></Field>
        </div>

        <h3>Annual leave</h3>
        <div className="form-grid">
          <Field label="Days added per month" hint={s.alAccrualMode === 'MONTHLY' ? 'Added for each completed month' : `${(s.alDaysPerMonth * 12).toFixed(2)} days available at the start of the leave year`}>
            <input type="number" min={0} max={5} step={0.01} value={s.alDaysPerMonth} onChange={(e) => set('alDaysPerMonth', Number(e.target.value))} />
          </Field>
          <Field label="How it is earned">
            <select value={s.alAccrualMode} onChange={(e) => set('alAccrualMode', e.target.value as Settings['alAccrualMode'])}>
              <option value="MONTHLY">Monthly accrual</option>
              <option value="UPFRONT">Full year up front</option>
            </select>
          </Field>
          <Field label="Most days carried into a new year" hint="Blank = no cap. Each year opens with last year's closing balance, up to this number.">
            <input type="number" min={0} placeholder="No cap" value={s.alMaxCarryForward ?? ''} onChange={(e) => set('alMaxCarryForward', e.target.value === '' ? null : Number(e.target.value))} />
          </Field>
        </div>

        <h3>Approval workflow</h3>
        <p className="muted">Requests go through the switched-on stages from top to bottom. Use the arrows to change the order. A stage is skipped when nobody other than the applicant can approve it. Requests already waiting continue with any stage they have not been through yet.</p>
        <ol className="workflow">
          {s.stages.map((st, i) => (
            <li key={st} className="workflow-step on">
              <span className="chain-num">{i + 1}</span>
              <span className="workflow-name">{s.stageLabels[st]}<span className="workflow-who">{STAGE_WHO[st]}</span></span>
              <span className="workflow-actions">
                <button type="button" className="btn btn-ghost btn-sm" disabled={i === 0} onClick={() => set('stages', move(s.stages, i, -1))} aria-label={`Move ${s.stageLabels[st]} up`}>↑</button>
                <button type="button" className="btn btn-ghost btn-sm" disabled={i === s.stages.length - 1} onClick={() => set('stages', move(s.stages, i, 1))} aria-label={`Move ${s.stageLabels[st]} down`}>↓</button>
                <button type="button" className="btn btn-ghost btn-sm" disabled={s.stages.length === 1} title={s.stages.length === 1 ? 'At least one stage is needed' : undefined} onClick={() => set('stages', s.stages.filter((x) => x !== st))}>Turn off</button>
              </span>
            </li>
          ))}
          {STAGES.filter((st) => !s.stages.includes(st)).map((st) => (
            <li key={st} className="workflow-step off">
              <span className="chain-num">–</span>
              <span className="workflow-name">{s.stageLabels[st]}<span className="workflow-who">{STAGE_WHO[st]}</span></span>
              <span className="workflow-actions">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => set('stages', [...s.stages, st])}>Turn on</button>
              </span>
            </li>
          ))}
        </ol>
        <p className="foot-note">Who approves each stage is set on the Employees page: the employee's Head of Department (manager), or anyone with the HR, HR Manager or GM role. Click <strong>Save settings</strong> to apply.</p>
      </div>

      <div className="card table-card">
        <div className="card-head"><h3>Leave types</h3><span className="muted">Changes save as you edit</span></div>
        <div className="table-scroll">
          <table className="table types-table">
            <thead>
              <tr><th>Type</th><th className="num">Days / year</th><th>Counts</th><th>Paid</th><th>Paid in probation</th><th>Document</th><th>Active</th></tr>
            </thead>
            <tbody>
              {types.map((t) => (
                <tr key={t.id}>
                  <td>
                    <div className="type-edit">
                      <input type="color" value={t.color} onChange={(e) => saveType(t, { color: e.target.value })} aria-label={`${t.name} colour`} />
                      <div><strong>{t.name}</strong><div className="sub">{t.code}{t.accrues ? ' · earned monthly' : ''}{t.oncePerEmployment ? ' · once per employment' : ''}{t.minServiceMonths ? ` · after ${t.minServiceMonths} months` : ''}</div></div>
                    </div>
                  </td>
                  <td className="num">
                    {t.accrues ? <span className="muted">See above</span> : (
                      <input className="num-input" type="number" min={0} placeholder="No cap" defaultValue={t.annualDays ?? ''}
                        onBlur={(e) => { const v = e.target.value === '' ? null : Number(e.target.value); if (v !== t.annualDays) saveType(t, { annualDays: v }); }} />
                    )}
                  </td>
                  <td>
                    <select value={t.countMode} onChange={(e) => saveType(t, { countMode: e.target.value as LeaveType['countMode'] })}>
                      <option value="WORKING">Working days</option>
                      <option value="CALENDAR">Calendar days</option>
                    </select>
                  </td>
                  <td><input type="checkbox" checked={t.paid} onChange={(e) => saveType(t, { paid: e.target.checked })} aria-label="Paid" /></td>
                  <td><input type="checkbox" checked={t.allowDuringProbation} onChange={(e) => saveType(t, { allowDuringProbation: e.target.checked })} aria-label="Paid during probation" /></td>
                  <td><input type="checkbox" checked={t.requiresDocument} onChange={(e) => saveType(t, { requiresDocument: e.target.checked })} aria-label="Needs document" /></td>
                  <td><input type="checkbox" checked={t.active} onChange={(e) => saveType(t, { active: e.target.checked })} aria-label="Active" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="foot-note pad">Sick leave pays the first 15 days in full, the next 30 at half pay and the last 45 unpaid. Maternity pays 45 days in full and 15 at half pay. These bands follow UAE law and are fixed in the rules.</p>
      </div>
    </div>
  );
}
