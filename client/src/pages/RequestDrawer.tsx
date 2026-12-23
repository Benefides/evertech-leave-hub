import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import type { LeaveRequest } from '../types';
import { Drawer, Notice, Spinner, StatusBadge, TypeChip } from '../components/ui';
import { Icon } from '../components/Icon';
import { fmtDate, fmtDateTime, fmtNum } from '../format';

const DECISION_LABEL: Record<string, string> = {
  SUBMITTED: 'Submitted', APPROVED: 'Approved', REJECTED: 'Rejected', CANCELLED: 'Cancelled', SKIPPED: 'Skipped', EDITED: 'Pay split changed',
};

export default function RequestDrawer({ id, onClose, onChanged }: { id: number; onClose: () => void; onChanged: () => Promise<void> }) {
  const [r, setR] = useState<LeaveRequest | null>(null);
  const [error, setError] = useState('');
  const [comment, setComment] = useState('');
  const [split, setSplit] = useState({ fullPayDays: 0, halfPayDays: 0, unpaidDays: 0 });
  const [busy, setBusy] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await api.get<LeaveRequest>(`/api/requests/${id}`);
      setR(d);
      setSplit({ fullPayDays: d.fullPayDays, halfPayDays: d.halfPayDays, unpaidDays: d.unpaidDays });
    } catch (e) { setError((e as Error).message); }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  async function act(kind: 'approve' | 'reject' | 'cancel') {
    if (!r) return;
    setBusy(true); setError('');
    try {
      const splitChanged = r.can.editSplit &&
        (split.fullPayDays !== r.fullPayDays || split.halfPayDays !== r.halfPayDays || split.unpaidDays !== r.unpaidDays);
      await api.post(`/api/requests/${r.id}/${kind}`, {
        comment: comment || undefined, ...(kind === 'approve' && splitChanged ? { split } : {}),
      });
      setComment(''); setConfirmCancel(false);
      await load();
      await onChanged();
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }

  async function saveSplit() {
    if (!r) return;
    setBusy(true); setError('');
    try { await api.patch(`/api/requests/${r.id}/split`, split); await load(); await onChanged(); }
    catch (e) { setError((e as Error).message); }
    setBusy(false);
  }

  async function upload(files: FileList | null) {
    if (!r || !files?.length) return;
    const fd = new FormData();
    Array.from(files).slice(0, 5).forEach((f) => fd.append('files', f));
    setBusy(true); setError('');
    try { await api.post(`/api/requests/${r.id}/attachments`, fd); await load(); await onChanged(); }
    catch (e) { setError((e as Error).message); }
    setBusy(false);
  }

  if (!r) {
    return <Drawer title="Leave request" onClose={onClose}>{error ? <Notice kind="error">{error}</Notice> : <Spinner />}</Drawer>;
  }

  const splitTotal = Math.round((split.fullPayDays + split.halfPayDays + split.unpaidDays) * 100) / 100;
  const splitDirty = split.fullPayDays !== r.fullPayDays || split.halfPayDays !== r.halfPayDays || split.unpaidDays !== r.unpaidDays;
  const b = r.check?.balance;

  return (
    <Drawer
      title={r.employee.name}
      subtitle={<><span className="mono">{r.number}</span> · <StatusBadge status={r.status} stage={r.currentStageLabel} /></>}
      onClose={onClose}
      footer={
        r.can.act || r.can.cancel ? (
          <div className="drawer-actions">
            {r.can.act ? (
              <>
                <textarea rows={2} placeholder="Comment (required to reject)" value={comment} onChange={(e) => setComment(e.target.value)} />
                <div className="btn-row">
                  <button className="btn btn-danger-outline" disabled={busy || !comment.trim()} onClick={() => act('reject')} title={!comment.trim() ? 'Add a comment to reject' : ''}>
                    <Icon name="x" /> Reject
                  </button>
                  <button className="btn btn-primary" disabled={busy || (splitDirty && splitTotal !== r.days)} onClick={() => act('approve')}>
                    <Icon name="check" /> Approve{r.currentStageLabel ? ` as ${r.currentStageLabel}` : ''}
                  </button>
                </div>
              </>
            ) : null}
            {r.can.cancel && !r.can.act ? (
              confirmCancel ? (
                <div className="confirm">
                  <span>Cancel this {r.status === 'APPROVED' ? 'approved ' : ''}leave? {r.status === 'APPROVED' ? 'The days go back to the balance and HR is told.' : ''}</span>
                  <input placeholder="Reason (optional)" value={comment} onChange={(e) => setComment(e.target.value)} />
                  <div className="btn-row">
                    <button className="btn btn-ghost" onClick={() => setConfirmCancel(false)}>Keep it</button>
                    <button className="btn btn-danger" disabled={busy} onClick={() => act('cancel')}>Yes, cancel leave</button>
                  </div>
                </div>
              ) : (
                <button className="btn btn-danger-outline" onClick={() => setConfirmCancel(true)}>Cancel request</button>
              )
            ) : null}
          </div>
        ) : undefined
      }
    >
      {error ? <Notice kind="error">{error}</Notice> : null}

      <section className="d-section">
        <div className="d-hero">
          <TypeChip name={r.leaveType.name} color={r.leaveType.color} />
          <div className="d-dates">{fmtDate(r.startDate, true)}{r.startDate !== r.endDate ? <> → {fmtDate(r.endDate, true)}</> : null}</div>
          <div className="d-days">
            {fmtNum(r.days)} {r.days === 1 ? 'day' : 'days'}
            {r.halfDay !== 'NONE' ? ` (${r.halfDay === 'FIRST_HALF' ? 'first half' : 'second half'})` : ''}
          </div>
        </div>
        <dl className="d-grid">
          <div><dt>Employee no.</dt><dd>{r.employee.code}</dd></div>
          <div><dt>Department</dt><dd>{r.employee.department ?? '—'}</dd></div>
          <div><dt>Designation</dt><dd>{r.employee.designation ?? '—'}</dd></div>
          <div><dt>Head of department</dt><dd>{r.employee.hod ?? '—'}</dd></div>
          <div><dt>Contact while away</dt><dd>{r.contactWhileAway ?? '—'}</dd></div>
          <div><dt>Handed over to</dt><dd>{r.handoverTo ?? '—'}</dd></div>
          <div className="span2"><dt>Reason</dt><dd>{r.reason ?? '—'}</dd></div>
          {r.createdBy ? <div className="span2"><dt>Applied by</dt><dd>{r.createdBy} on their behalf</dd></div> : null}
          {r.status === 'PENDING' && r.currentApprovers?.length ? (
            <div className="span2"><dt>Waiting on</dt><dd>{r.currentApprovers.join(', ')} ({r.currentStageLabel})</dd></div>
          ) : null}
        </dl>
      </section>

      <section className="d-section">
        <h4>Pay split</h4>
        {r.can.editSplit ? (
          <>
            <div className="split-edit">
              {(['fullPayDays', 'halfPayDays', 'unpaidDays'] as const).map((k) => (
                <label key={k}>
                  <span>{k === 'fullPayDays' ? 'Full pay' : k === 'halfPayDays' ? 'Half pay' : 'Unpaid (LOP)'}</span>
                  <input type="number" step="0.5" min="0" value={split[k]}
                    onChange={(e) => setSplit((s) => ({ ...s, [k]: Number(e.target.value) }))} />
                </label>
              ))}
            </div>
            <div className={`split-total ${splitTotal !== r.days ? 'bad' : ''}`}>
              Total {fmtNum(splitTotal)} of {fmtNum(r.days)} days
              {r.check && (r.check.suggested.fullPayDays !== split.fullPayDays || r.check.suggested.unpaidDays !== split.unpaidDays || r.check.suggested.halfPayDays !== split.halfPayDays) ? (
                <button className="link" onClick={() => setSplit(r.check!.suggested)}>Use suggested ({r.check.suggested.fullPayDays} / {r.check.suggested.halfPayDays} / {r.check.suggested.unpaidDays})</button>
              ) : null}
              {splitDirty && !r.can.act ? <button className="btn btn-sm btn-outline" disabled={busy || splitTotal !== r.days} onClick={saveSplit}>Save split</button> : null}
            </div>
          </>
        ) : (
          <div className="split-view">
            <span><strong>{fmtNum(r.fullPayDays)}</strong> full pay</span>
            {r.halfPayDays > 0 ? <span><strong>{fmtNum(r.halfPayDays)}</strong> half pay</span> : null}
            <span className={r.unpaidDays > 0 ? 'lop' : ''}><strong>{fmtNum(r.unpaidDays)}</strong> unpaid (LOP)</span>
          </div>
        )}
      </section>

      {b && (r.can.act || r.can.editSplit) ? (
        <section className="d-section check-box">
          <h4>Balance check <span className="muted">(as on {fmtDate(r.startDate)}, excluding this request)</span></h4>
          <dl className="d-grid three">
            <div><dt>{b.entitlement != null && b.fullYear !== b.entitlement ? 'Earned so far' : 'Entitlement'}</dt><dd>{fmtNum(b.entitlement)}</dd></div>
            <div><dt>Used</dt><dd>{fmtNum(b.used)}</dd></div>
            <div><dt>Pending</dt><dd>{fmtNum(b.pending)}</dd></div>
            <div><dt>Available</dt><dd className={b.available != null && b.available < r.days ? 'lop' : ''}>{fmtNum(b.available)}</dd></div>
            <div><dt>Probation ends</dt><dd>{fmtDate(r.check!.probationEnds)}</dd></div>
          </dl>
          {r.check!.warnings.map((w) => <Notice key={w}>{w}</Notice>)}
        </section>
      ) : r.warnings.length ? (
        <section className="d-section">{r.warnings.map((w) => <Notice key={w}>{w}</Notice>)}</section>
      ) : null}

      <section className="d-section">
        <h4>Documents</h4>
        {r.attachments.length ? (
          <ul className="files">
            {r.attachments.map((a) => (
              <li key={a.id}><a href={`/api/attachments/${a.id}`} target="_blank" rel="noreferrer"><Icon name="file" size={16} /> {a.fileName}</a><span className="muted">{Math.ceil(a.size / 1024)} KB</span></li>
            ))}
          </ul>
        ) : <p className="muted">No documents attached.</p>}
        {r.can.attach ? (
          <label className="btn btn-sm btn-outline file-btn">
            <Icon name="paperclip" size={16} /> Add document
            <input type="file" multiple accept=".pdf,.doc,.docx,image/*" onChange={(e) => upload(e.target.files)} />
          </label>
        ) : null}
      </section>

      <section className="d-section">
        <h4>History</h4>
        <ol className="timeline">
          {r.history.map((h, i) => (
            <li key={i} className={`tl tl-${h.decision.toLowerCase()}`}>
              <div className="tl-dot" />
              <div>
                <div className="tl-title">
                  {DECISION_LABEL[h.decision] ?? h.decision}
                  {h.stageLabel && h.decision !== 'SUBMITTED' ? <span className="muted"> · {h.stageLabel}</span> : null}
                </div>
                <div className="tl-meta">{h.actor ?? 'System'} · {fmtDateTime(h.at)}</div>
                {h.comment ? <div className="tl-comment">{h.comment}</div> : null}
              </div>
            </li>
          ))}
        </ol>
      </section>
    </Drawer>
  );
}
