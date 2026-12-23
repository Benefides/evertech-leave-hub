import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { useApp } from '../App';
import type { Employee, Role } from '../types';
import { Empty, Field, Modal, Notice, Spinner } from '../components/ui';
import { Icon } from '../components/Icon';
import { fmtDate, ROLE_LABEL } from '../format';

const ROLES: Role[] = ['HOD', 'HR', 'HR_MANAGER', 'GM', 'ADMIN'];
const TEMPLATE = 'code,name,email,department,designation,gender,joinDate,hodCode,roles,alOpeningBalance\n10020,Sample Name,sample.name@evertechme.com,IT Infrastructure,Network Engineer,M,01/02/2025,10004,EMPLOYEE,0\n';

export default function EmployeesPage() {
  const { me } = useApp();
  const [rows, setRows] = useState<Employee[] | null>(null);
  const [q, setQ] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [editing, setEditing] = useState<Employee | 'new' | null>(null);
  const [importing, setImporting] = useState(false);

  const load = useCallback(() => api.get<Employee[]>(`/api/employees${showInactive ? '?inactive=1' : ''}`).then(setRows), [showInactive]);
  useEffect(() => { load(); }, [load]);

  const shown = useMemo(() => (rows ?? []).filter((e) => {
    const t = q.toLowerCase();
    return !t || e.name.toLowerCase().includes(t) || e.code.toLowerCase().includes(t) || (e.department ?? '').toLowerCase().includes(t);
  }), [rows, q]);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="display">Employees</h1>
          <div className="page-sub">{rows ? `${rows.filter((r) => r.active).length} active` : ''} · Sign-in uses each person's Microsoft 365 email</div>
        </div>
        {me.canManagePeople ? (
          <div className="btn-row">
            <button className="btn btn-outline" onClick={() => setImporting(true)}><Icon name="upload" /> Import CSV</button>
            <button className="btn btn-primary" onClick={() => setEditing('new')}><Icon name="plus" /> Add employee</button>
          </div>
        ) : null}
      </div>

      <div className="filters">
        <div className="input-icon grow"><Icon name="search" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, employee number or department" /></div>
        <label className="check"><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Show inactive</label>
      </div>

      <div className="card table-card">
        {rows == null ? <div className="pad"><Spinner /></div> : shown.length === 0 ? <Empty icon="users" title="No employees" /> : (
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr><th>Employee</th><th>Department</th><th>Head of dept</th><th>Joined</th><th>Roles</th><th className="num">AL b/f</th><th /></tr>
              </thead>
              <tbody>
                {shown.map((e) => (
                  <tr key={e.id} className={e.active ? '' : 'row-past'} onClick={() => me.canManagePeople && setEditing(e)}>
                    <td><strong>{e.name}</strong><div className="sub">{e.code} · {e.email}</div></td>
                    <td>{e.department ?? '—'}<div className="sub">{e.designation ?? ''}</div></td>
                    <td>{e.hodName ?? '—'}</td>
                    <td>{fmtDate(e.joinDate)}{e.inProbation ? <div className="sub lop">Probation to {fmtDate(e.probationEnds)}</div> : null}</td>
                    <td><div className="role-tags">{e.roles.filter((r) => r !== 'EMPLOYEE').map((r) => <span key={r} className="role-tag">{ROLE_LABEL[r]}</span>)}</div></td>
                    <td className="num">{e.alOpeningBalance}{e.alOpeningYear ? <div className="sub">into {e.alOpeningYear}</div> : null}</td>
                    <td className="sub">{e.active ? (e.ssoLinked ? 'Signed in' : 'Not signed in yet') : 'Inactive'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editing ? <EmployeeModal employee={editing === 'new' ? null : editing} all={rows ?? []} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} /> : null}
      {importing ? <ImportModal onClose={() => setImporting(false)} onDone={load} /> : null}
    </div>
  );
}

function EmployeeModal({ employee, all, onClose, onSaved }: { employee: Employee | null; all: Employee[]; onClose: () => void; onSaved: () => void }) {
  const { me } = useApp();
  const [f, setF] = useState({
    code: employee?.code ?? '', name: employee?.name ?? '', email: employee?.email ?? '',
    department: employee?.department ?? '', designation: employee?.designation ?? '', gender: employee?.gender ?? '',
    joinDate: employee?.joinDate ?? '', probationMonths: employee?.probationMonths?.toString() ?? '',
    hodId: employee?.hodId?.toString() ?? '', roles: employee?.roles ?? ['EMPLOYEE'] as Role[],
    alOpeningBalance: employee?.alOpeningBalance?.toString() ?? '0', alOpeningYear: employee?.alOpeningYear?.toString() ?? '', active: employee?.active ?? true,
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: unknown) => setF((x) => ({ ...x, [k]: v }));
  const toggleRole = (r: Role) => set('roles', f.roles.includes(r) ? f.roles.filter((x) => x !== r) : [...f.roles, r]);
  const departments = [...new Set(all.map((e) => e.department).filter(Boolean))] as string[];

  async function save() {
    setBusy(true); setError('');
    const body = {
      code: f.code, name: f.name, email: f.email, department: f.department || null, designation: f.designation || null,
      gender: f.gender || null, joinDate: f.joinDate, probationMonths: f.probationMonths === '' ? null : Number(f.probationMonths),
      hodId: f.hodId ? Number(f.hodId) : null, roles: f.roles, alOpeningBalance: Number(f.alOpeningBalance || 0),
      alOpeningYear: f.alOpeningYear ? Number(f.alOpeningYear) : null, active: f.active,
    };
    try {
      if (employee) await api.patch(`/api/employees/${employee.id}`, body); else await api.post('/api/employees', body);
      onSaved();
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }

  return (
    <Modal title={employee ? `Edit ${employee.name}` : 'Add employee'} onClose={onClose} wide footer={
      <><button className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy} onClick={save}>Save</button></>
    }>
      <div className="form-grid">
        <Field label="Employee no."><input value={f.code} onChange={(e) => set('code', e.target.value)} /></Field>
        <Field label="Full name"><input value={f.name} onChange={(e) => set('name', e.target.value)} /></Field>
        <Field label="Work email" hint="Must match their Microsoft 365 sign-in"><input type="email" value={f.email} onChange={(e) => set('email', e.target.value)} /></Field>
        <Field label="Gender" hint="Used for maternity leave"><select value={f.gender} onChange={(e) => set('gender', e.target.value)}><option value="">Not set</option><option value="MALE">Male</option><option value="FEMALE">Female</option></select></Field>
        <Field label="Department">
          <input list="depts" value={f.department} onChange={(e) => set('department', e.target.value)} />
          <datalist id="depts">{departments.map((d) => <option key={d} value={d} />)}</datalist>
        </Field>
        <Field label="Designation"><input value={f.designation} onChange={(e) => set('designation', e.target.value)} /></Field>
        <Field label="Joining date"><input type="date" value={f.joinDate} onChange={(e) => set('joinDate', e.target.value)} /></Field>
        <Field label="Probation (months)" hint="Blank = company default"><input type="number" min="0" max="12" value={f.probationMonths} onChange={(e) => set('probationMonths', e.target.value)} /></Field>
        <Field label="Head of department" hint="First approver for this person">
          <select value={f.hodId} onChange={(e) => set('hodId', e.target.value)}>
            <option value="">None</option>
            {all.filter((e) => e.active && e.id !== employee?.id).map((e) => <option key={e.id} value={e.id}>{e.name} · {e.code}</option>)}
          </select>
        </Field>
        <div className="row2">
          <Field label="AL brought forward" hint="Days carried into the leave year on the right"><input type="number" step="0.5" value={f.alOpeningBalance} onChange={(e) => set('alOpeningBalance', e.target.value)} /></Field>
          <Field label="Into leave year" hint="Later years roll over automatically"><input type="number" min={2000} max={2100} placeholder={me.settings.leaveYear.slice(0, 4)} value={f.alOpeningYear} onChange={(e) => set('alOpeningYear', e.target.value)} /></Field>
        </div>
        <div className="field span2">
          <span className="field-label">Roles</span>
          <div className="role-picks">
            {ROLES.map((r) => (
              <label key={r} className={`role-pick ${f.roles.includes(r) ? 'on' : ''} ${r === 'ADMIN' && !me.roles.includes('ADMIN') ? 'disabled' : ''}`}>
                <input type="checkbox" checked={f.roles.includes(r)} disabled={r === 'ADMIN' && !me.roles.includes('ADMIN')} onChange={() => toggleRole(r)} />
                {ROLE_LABEL[r]}
              </label>
            ))}
          </div>
          <span className="field-hint">HR, HR Manager and GM approve at their stage of the chain. Admin can change settings.</span>
        </div>
        {employee ? (
          <label className="check span2"><input type="checkbox" checked={f.active} onChange={(e) => set('active', e.target.checked)} /> Active (untick when someone leaves; their history is kept)</label>
        ) : null}
      </div>
      {error ? <Notice kind="error">{error}</Notice> : null}
    </Modal>
  );
}

function ImportModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [results, setResults] = useState<Array<{ row: number; code: string; status: string; message?: string }> | null>(null);
  const [error, setError] = useState('');
  async function run() {
    if (!file) return;
    setError('');
    const fd = new FormData(); fd.append('file', file);
    try {
      const r = await api.post<{ results: typeof results }>('/api/employees/import', fd);
      setResults(r.results); onDone();
    } catch (e) { setError((e as Error).message); }
  }
  const tplHref = `data:text/csv;charset=utf-8,${encodeURIComponent(TEMPLATE)}`;
  return (
    <Modal title="Import employees from CSV" onClose={onClose} footer={
      <><button className="btn btn-ghost" onClick={onClose}>Close</button><button className="btn btn-primary" disabled={!file} onClick={run}>Import</button></>
    }>
      <p>Columns: <code>code, name, email, department, designation, gender, joinDate, hodCode, roles, alOpeningBalance</code>. Existing employee numbers are updated. Dates can be YYYY-MM-DD or DD/MM/YYYY. Roles can be several, separated by <code>;</code> (HOD; HR; HR_MANAGER; GM).</p>
      <p><a href={tplHref} download="employees-template.csv">Download a template</a></p>
      <label className="file-drop"><Icon name="paperclip" /><span>{file ? file.name : 'Choose CSV file'}</span><input type="file" accept=".csv,text/csv" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
      {error ? <Notice kind="error">{error}</Notice> : null}
      {results ? (
        <div className="import-results">
          <p><strong>{results.filter((r) => r.status !== 'error').length}</strong> imported, <strong>{results.filter((r) => r.status === 'error').length}</strong> with errors.</p>
          <ul>{results.filter((r) => r.status === 'error' || r.message).map((r) => <li key={r.row}>Row {r.row} ({r.code || 'no code'}): {r.message}</li>)}</ul>
        </div>
      ) : null}
    </Modal>
  );
}
