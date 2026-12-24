import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { useApp } from '../App';
import type { Employee, Evaluation, HalfDay, LeaveRequest } from '../types';
import { Field, Modal, Notice } from '../components/ui';
import { Icon } from '../components/Icon';
import { fmtNum, todayISO } from '../format';

export default function ApplyModal({ onClose, onCreated }: { onClose: () => void; onCreated: (r: LeaveRequest) => void }) {
  const { me, leaveTypes } = useApp();
  const [employees, setEmployees] = useState<Employee[]>([]);
  // The /admin account has no leave of its own, so it must pick an employee (0 = none yet).
  const [employeeId, setEmployeeId] = useState<number>(me.isSystemAdmin ? 0 : me.id);
  const [typeId, setTypeId] = useState<number>(leaveTypes[0]?.id ?? 0);
  const [start, setStart] = useState(todayISO());
  const [end, setEnd] = useState(todayISO());
  const [halfDay, setHalfDay] = useState<HalfDay>('NONE');
  const [reason, setReason] = useState('');
  const [contact, setContact] = useState('');
  const [handover, setHandover] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [preview, setPreview] = useState<Evaluation | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (me.canApplyForOthers) api.get<Employee[]>('/api/employees').then(setEmployees);
  }, [me.canApplyForOthers]);

  const applicant = employees.find((e) => e.id === employeeId);
  const gender = employeeId === me.id ? me.gender : applicant?.gender ?? null;
  const types = useMemo(() => leaveTypes.filter((t) => !t.gender || !gender || t.gender === gender), [leaveTypes, gender]);
  const type = types.find((t) => t.id === typeId);
  const singleDay = start && start === end;

  useEffect(() => { if (!types.some((t) => t.id === typeId) && types[0]) setTypeId(types[0].id); }, [types, typeId]);
  useEffect(() => { if (!singleDay && halfDay !== 'NONE') setHalfDay('NONE'); }, [singleDay, halfDay]);

  useEffect(() => {
    if (!start || !end || !typeId) return;
    if (!employeeId || end < start) { setPreview(null); return; }
    const t = setTimeout(async () => {
      try {
        const p = await api.post<Evaluation>('/api/requests/preview', {
          employeeId, leaveTypeId: typeId, startDate: start, endDate: end, halfDay, hasDocument: files.length > 0,
        });
        setPreview(p);
      } catch (e) { setError((e as Error).message); }
    }, 200);
    return () => clearTimeout(t);
  }, [employeeId, typeId, start, end, halfDay, files.length]);

  async function submit() {
    setBusy(true); setError('');
    try {
      const r = await api.post<LeaveRequest>('/api/requests', {
        employeeId, leaveTypeId: typeId, startDate: start, endDate: end, halfDay, hasDocument: files.length > 0,
        reason: reason || undefined, contactWhileAway: contact || undefined, handoverTo: handover || undefined,
      });
      if (files.length) {
        const fd = new FormData();
        files.forEach((f) => fd.append('files', f));
        await api.post(`/api/requests/${r.id}/attachments`, fd);
      }
      onCreated(r);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  const blocked = !preview || preview.errors.length > 0 || end < start;

  return (
    <Modal title="Apply for leave" onClose={onClose} wide footer={
      <>
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" disabled={blocked || busy} onClick={submit}>
          {busy ? 'Submitting…' : 'Submit request'}
        </button>
      </>
    }>
      <div className="apply-grid">
        <div className="apply-form">
          {me.canApplyForOthers ? (
            <Field label="Employee" hint={employeeId && employeeId !== me.id ? 'You are applying on their behalf. They will be notified.' : undefined}>
              <select value={employeeId} onChange={(e) => setEmployeeId(Number(e.target.value))}>
                {me.isSystemAdmin
                  ? <option value={0} disabled>Choose an employee…</option>
                  : <option value={me.id}>Myself ({me.name})</option>}
                {employees.filter((e) => e.id !== me.id).map((e) => <option key={e.id} value={e.id}>{e.name} · {e.code}</option>)}
              </select>
            </Field>
          ) : null}
          <Field label="Leave type" hint={type?.description ?? undefined}>
            <select value={typeId} onChange={(e) => setTypeId(Number(e.target.value))}>
              {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </Field>
          <div className="row2">
            <Field label="From">
              <input type="date" value={start} onChange={(e) => { setStart(e.target.value); if (e.target.value > end) setEnd(e.target.value); }} />
            </Field>
            <Field label="To">
              <input type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} />
            </Field>
          </div>
          {singleDay ? (
            <div className="field">
              <span className="field-label">Duration</span>
              <div className="segmented small">
                {(['NONE', 'FIRST_HALF', 'SECOND_HALF'] as HalfDay[]).map((h) => (
                  <button key={h} type="button" className={halfDay === h ? 'on' : ''} onClick={() => setHalfDay(h)}>
                    {h === 'NONE' ? 'Full day' : h === 'FIRST_HALF' ? 'First half' : 'Second half'}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          <Field label="Reason">
            <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} placeholder="Optional for annual leave" />
          </Field>
          <div className="row2">
            <Field label="Contact while away"><input value={contact} onChange={(e) => setContact(e.target.value)} placeholder="Phone or email" /></Field>
            <Field label="Work handed over to"><input value={handover} onChange={(e) => setHandover(e.target.value)} placeholder="Colleague's name" /></Field>
          </div>
          <div className="field">
            <span className="field-label">Supporting documents{type?.requiresDocument ? ' (required)' : ''}</span>
            <label className="file-drop">
              <Icon name="paperclip" />
              <span>{files.length ? files.map((f) => f.name).join(', ') : 'Attach PDF, Word or image files (up to 5)'}</span>
              <input type="file" multiple accept=".pdf,.doc,.docx,image/*" onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, 5))} />
            </label>
          </div>
        </div>

        <aside className="apply-summary">
          <h3>Summary</h3>
          {!preview ? <p className="muted">Pick dates to see the day count.</p> : (
            <>
              <div className="sum-days">
                <span className="sum-big">{fmtNum(preview.days)}</span>
                <span>{preview.days === 1 ? 'day' : 'days'} {type?.countMode === 'CALENDAR' ? '(calendar days)' : '(working days)'}</span>
              </div>
              <dl className="sum-list">
                <div><dt>Full pay</dt><dd>{fmtNum(preview.fullPayDays)}</dd></div>
                {preview.halfPayDays > 0 ? <div><dt>Half pay</dt><dd>{fmtNum(preview.halfPayDays)}</dd></div> : null}
                <div className={preview.unpaidDays > 0 ? 'lop' : ''}><dt>Unpaid (LOP)</dt><dd>{fmtNum(preview.unpaidDays)}</dd></div>
                {preview.balance.available != null ? (
                  <div><dt>{preview.balance.name} available</dt><dd>{fmtNum(preview.balance.available)}</dd></div>
                ) : null}
                {preview.firstStage ? <div><dt>First approver</dt><dd>{preview.firstStage}</dd></div> : null}
              </dl>
              {preview.errors.map((e) => <Notice key={e} kind="error">{e}</Notice>)}
              {preview.warnings.map((w) => <Notice key={w}>{w}</Notice>)}
              {!preview.errors.length && !preview.warnings.length ? <Notice kind="ok">Fully covered by the balance.</Notice> : null}
            </>
          )}
          {error ? <Notice kind="error">{error}</Notice> : null}
        </aside>
      </div>
    </Modal>
  );
}
