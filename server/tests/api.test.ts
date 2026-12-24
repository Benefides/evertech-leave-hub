// End-to-end API checks against a running server with demo data.
// Start the server with AUTH_MODE=dev, seed with --demo, then: npm test

const BASE = process.env.API_URL ?? 'http://localhost:4000';
let passed = 0;
let failed = 0;

function check(name: string, cond: unknown, detail?: unknown) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}`, detail ?? ''); }
}

class Client {
  cookie = '';
  async call(method: string, path: string, body?: unknown, headers: Record<string, string> = { 'x-elh': '1' }) {
    const res = await fetch(BASE + path, {
      method,
      headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers, cookie: this.cookie },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    const text = await res.text();
    let data: any = text;
    try { data = JSON.parse(text); } catch { /* csv */ }
    return { status: res.status, data };
  }
  get(p: string) { return this.call('GET', p); }
  post(p: string, b?: unknown) { return this.call('POST', p, b ?? {}); }
}

const users: Record<string, number> = {};
async function as(code: string) {
  const c = new Client();
  const r = await c.post('/api/auth/dev-login', { employeeId: users[code] });
  if (r.status !== 200) throw new Error(`login ${code} failed`);
  return c;
}

async function main() {
  const anon = new Client();
  const list = await anon.get('/api/auth/dev-users');
  for (const u of list.data) users[u.code] = u.id;
  check('dev users listed', Object.keys(users).length >= 10);
  check('API needs sign-in', (await anon.get('/api/me')).status === 401);

  const types: Record<string, number> = {};
  const jibin = await as('10006');
  for (const t of (await jibin.get('/api/leave-types')).data) types[t.code] = t.id;

  console.log('\nDay counting');
  let p = await jibin.post('/api/requests/preview', { leaveTypeId: types.AL, startDate: '2026-12-31', endDate: '2027-01-04' });
  check('Thu–Mon over New Year = 2 days (holiday + weekend skipped)', p.data.days === 2, p.data);
  p = await jibin.post('/api/requests/preview', { leaveTypeId: types.AL, startDate: '2027-01-12', endDate: '2027-01-12', halfDay: 'FIRST_HALF' });
  check('half day = 0.5', p.data.days === 0.5, p.data);
  p = await jibin.post('/api/requests/preview', { leaveTypeId: types.AL, startDate: '2027-01-09', endDate: '2027-01-10' });
  check('weekend-only request is refused', p.data.errors?.length > 0, p.data);

  console.log('\nBalance and LOP');
  const priyaSetup = await as('10002');
  const cap = await priyaSetup.call('PUT', '/api/settings', { alMaxCarryForward: 3 });
  check('carry-forward cap set to 3', cap.data.alMaxCarryForward === 3, cap.data);
  let b26 = (await priyaSetup.get('/api/balances?asOf=2026-12-31&employeeId=' + users['10006'])).data.rows[0].balances.find((b: any) => b.code === 'AL');
  check('Jibin 2026 closes at 3 b/f + 30 full year − 10 used = 23', b26.fullYear - b26.used === 23 && b26.available === 20.5, b26);
  let b27 = (await priyaSetup.get('/api/balances?asOf=2027-01-01&employeeId=' + users['10006'])).data.rows[0].balances.find((b: any) => b.code === 'AL');
  check('2027 opens with 23 capped to 3', b27.openingBalance === 3, b27);
  p = await jibin.post('/api/requests/preview', { leaveTypeId: types.AL, startDate: '2027-01-04', endDate: '2027-01-08' });
  check('5 working days', p.data.days === 5, p.data);
  check('only carried-forward 3 days available in first month → 3 paid, 2 LOP', p.data.fullPayDays === 3 && p.data.unpaidDays === 2, p.data);
  check('LOP warning shown', p.data.warnings.some((w: string) => w.includes('LOP')), p.data.warnings);
  check('first approver is HOD', p.data.firstStage === 'Head of Department', p.data.firstStage);
  p = await jibin.post('/api/requests/preview', { leaveTypeId: types.AL, startDate: '2027-06-07', endDate: '2027-06-11' });
  check('by June 2027, 5 months accrued (12.5) + 3 opening → fully paid', p.data.fullPayDays === 5 && p.data.balance.available === 15.5, p.data.balance);

  console.log('\nApproval chain');
  const csrf = await jibin.call('POST', '/api/requests', { leaveTypeId: types.AL, startDate: '2027-01-04', endDate: '2027-01-08' }, {});
  check('POST without X-ELH header is blocked', csrf.status === 403);
  let r = await jibin.post('/api/requests', { leaveTypeId: types.AL, startDate: '2027-01-04', endDate: '2027-01-08', reason: 'Trip home' });
  check('request created', r.status === 201, r.data);
  const id = r.data.id;
  check('waiting on HOD', r.data.currentStage === 'HOD', r.data.currentStage);
  check('number format', /^LR-2027-\d{4}$/.test(r.data.number), r.data.number);
  check('applicant cannot approve', (await jibin.post(`/api/requests/${id}/approve`)).status === 403);
  const dup = await jibin.post('/api/requests', { leaveTypeId: types.AL, startDate: '2027-01-06', endDate: '2027-01-07' });
  check('overlapping request refused', dup.status === 400 && /Overlaps/.test(dup.data.error), dup.data);

  const anil = await as('10004');
  const st = await anil.get('/api/requests/stats');
  check('HOD sees 1 waiting', st.data.waitingForMe === 1, st.data);
  const fatimaEarly = await as('10003');
  check('HR cannot act at HOD stage', (await fatimaEarly.post(`/api/requests/${id}/approve`)).status === 403);
  r = await anil.post(`/api/requests/${id}/approve`, { comment: 'OK from IT' });
  check('HOD approved → HR', r.data.currentStage === 'HR', r.data);

  const fatima = fatimaEarly;
  const detail = await fatima.get(`/api/requests/${id}`);
  check('HR sees balance check', detail.data.check?.balance?.code === 'AL', detail.data.check);
  check('HR can edit split', detail.data.can.editSplit === true);
  const badSplit = await fatima.call('PATCH', `/api/requests/${id}/split`, { fullPayDays: 5, halfPayDays: 0, unpaidDays: 1 });
  check('split must add up', badSplit.status === 400, badSplit.data);
  r = await fatima.post(`/api/requests/${id}/approve`, { split: { fullPayDays: 4, halfPayDays: 0, unpaidDays: 1 } });
  check('HR approved with split → HR Manager', r.data.currentStage === 'HR_MANAGER' && r.data.fullPayDays === 4, r.data);
  check('split change logged', r.data.history.some((h: any) => h.decision === 'EDITED'));

  const priya = await as('10002');
  r = await priya.post(`/api/requests/${id}/approve`);
  check('HR Manager → GM', r.data.currentStage === 'GM');
  const rashid = await as('10001');
  r = await rashid.post(`/api/requests/${id}/approve`);
  check('GM → approved', r.data.status === 'APPROVED' && r.data.currentStage === null, r.data);
  check('second approve refused', (await rashid.post(`/api/requests/${id}/approve`)).status === 403);

  const mail = await jibin.get('/api/dev/outbox');
  check('emails queued for each step', mail.data.filter((m: any) => m.subject.includes(r.data.number)).length >= 5, mail.data.length);

  console.log('\nStage skipping');
  r = await fatima.post('/api/requests', { leaveTypeId: types.AL, startDate: '2027-07-05', endDate: '2027-07-06' });
  check('HR applicant: HOD is HR Manager', r.data.currentStage === 'HOD');
  r = await priya.post(`/api/requests/${r.data.id}/approve`);
  check('HR stage skipped (only HR is the applicant) → HR Manager', r.data.currentStage === 'HR_MANAGER', r.data);
  check('skip logged', r.data.history.some((h: any) => h.decision === 'SKIPPED' && h.stage === 'HR'));
  r = await priya.post(`/api/requests/${r.data.id}/approve`);
  check('HR Manager (also HOD) can approve the next stage', r.data.currentStage === 'GM', r.data);

  console.log('\nProbation and leave types');
  const irfan = await as('10008');
  p = await irfan.post('/api/requests/preview', { leaveTypeId: types.AL, startDate: '2027-01-11', endDate: '2027-01-12' });
  check('AL in probation is unpaid', p.data.unpaidDays === 2 && p.data.warnings.some((w: string) => w.includes('probation')), p.data);
  // The live copy may have the certificate rule switched off; this check is about it being on.
  await priyaSetup.call('PATCH', `/api/leave-types/${types.SL}`, { requiresDocument: true });
  p = await irfan.post('/api/requests/preview', { leaveTypeId: types.SL, startDate: '2027-01-11', endDate: '2027-01-11' });
  check('SL in probation is unpaid + needs certificate', p.data.unpaidDays === 1 && p.data.warnings.some((w: string) => w.includes('document')), p.data);
  p = await irfan.post('/api/requests/preview', { leaveTypeId: types.STL, startDate: '2027-01-11', endDate: '2027-01-11' });
  check('study leave needs 24 months', p.data.errors.some((e: string) => e.includes('24 months')), p.data);
  p = await irfan.post('/api/requests/preview', { leaveTypeId: types.ML, startDate: '2027-01-11', endDate: '2027-01-11' });
  check('maternity not available to male employee', p.data.errors.length > 0, p.data);

  const ayesha = await as('10009');
  p = await ayesha.post('/api/requests/preview', { leaveTypeId: types.SL, startDate: '2027-02-01', endDate: '2027-02-26' });
  check('SL 20 days → 15 full + 5 half', p.data.days === 20 && p.data.fullPayDays === 15 && p.data.halfPayDays === 5, p.data);
  p = await ayesha.post('/api/requests/preview', { leaveTypeId: types.UL, startDate: '2027-02-01', endDate: '2027-02-02' });
  check('unpaid leave all LOP', p.data.unpaidDays === 2 && p.data.fullPayDays === 0, p.data);

  console.log('\nReject, cancel, apply on behalf');
  r = await ayesha.post('/api/requests', { leaveTypeId: types.AL, startDate: '2027-03-01', endDate: '2027-03-02' });
  const omar = await as('10005');
  check('reject needs a reason', (await omar.post(`/api/requests/${r.data.id}/reject`, {})).status === 400);
  const rej = await omar.post(`/api/requests/${r.data.id}/reject`, { comment: 'Quarter close' });
  check('HOD rejected', rej.data.status === 'REJECTED');
  r = await ayesha.post('/api/requests', { leaveTypeId: types.AL, startDate: '2027-03-15', endDate: '2027-03-16' });
  const can = await ayesha.post(`/api/requests/${r.data.id}/cancel`, { comment: 'Plans changed' });
  check('employee cancelled own pending request', can.data.status === 'CANCELLED');
  r = await fatima.post('/api/requests', { employeeId: users['10007'], leaveTypeId: types.AL, startDate: '2027-04-05', endDate: '2027-04-05' });
  check('HR applied on behalf', r.status === 201 && r.data.employee.code === '10007' && r.data.createdBy === 'Fatima Hassan', r.data);
  const forbidden = await ayesha.post('/api/requests', { employeeId: users['10007'], leaveTypeId: types.AL, startDate: '2027-04-06', endDate: '2027-04-06' });
  check('employee cannot apply for others', forbidden.status === 403);

  console.log('\nVisibility and reports');
  check('employee cannot open another person\'s request', (await ayesha.get(`/api/requests/${id}`)).status === 404);
  const mine = await jibin.get('/api/requests');
  check('employee list shows only own requests', mine.data.every((x: any) => x.employee.code === '10006'));
  const team = await anil.get('/api/requests?scope=team');
  check('HOD team list = IT staff only', team.data.length > 0 && team.data.every((x: any) => ['10006', '10007', '10008'].includes(x.employee.code)));
  const all = await fatima.get('/api/requests?leaveTypeId=' + types.AL + '&from=2027-01-01&to=2027-12-31');
  check('HR filter by type and dates', all.data.length >= 4 && all.data.every((x: any) => x.leaveType.code === 'AL'), all.data.length);
  const search = await fatima.get('/api/requests?q=10009');
  check('search by employee number', search.data.length > 0 && search.data.every((x: any) => x.employee.code === '10009'));
  const csv = await fatima.get('/api/requests/export.csv?status=APPROVED');
  check('CSV export', typeof csv.data === 'string' && csv.data.includes('Request No') && csv.data.includes('LR-2027'), String(csv.data).slice(0, 200));
  const stats = await fatima.get('/api/requests/stats');
  check('stats add up', stats.data.total === stats.data.pending + stats.data.approved + stats.data.rejected + stats.data.cancelled, stats.data);
  const bal = await fatima.get('/api/balances?asOf=2027-06-30');
  const demoCodes = ['10001', '10002', '10003', '10004', '10005', '10006', '10007', '10008', '10009', '10010'];
  check('HR sees balances for everyone', demoCodes.every((c) => bal.data.rows.some((r: any) => r.employee.code === c)), bal.data.rows.length);
  const jb = bal.data.rows.find((x: any) => x.employee.code === '10006').balances.find((b: any) => b.code === 'AL');
  check('Jibin AL 2027: 3 opening + 12.5 accrued − 4 used', jb.entitlement === 15.5 && jb.used === 4 && jb.available === 11.5, jb);
  const own = await jibin.get('/api/balances');
  check('employee sees only own balance', own.data.rows.length === 1);
  const cal = await jibin.get('/api/calendar?month=2027-01');
  const other = cal.data.entries.find((e: any) => e.employee !== 'Jibin Thomas');
  check('calendar has holiday', cal.data.holidays.some((h: any) => h.date === '2027-01-01'));
  check('calendar shows own leave', cal.data.entries.some((e: any) => e.employee === 'Jibin Thomas' && e.leaveType === 'Annual Leave'));
  check('others hidden as "On leave" (or none in month)', !other || other.leaveType === 'On leave', other);

  console.log('\nAdmin');
  const emp = await fatima.post('/api/employees', { code: '10011', name: 'Test Person', email: 'Test.Person@demo.evertech.local', joinDate: '2027-01-03', department: 'Sales', hodId: users['10005'] });
  check('HR adds employee (email lower-cased)', emp.status === 201 && emp.data.email === 'test.person@demo.evertech.local', emp.data);
  check('employee cannot add employees', (await jibin.post('/api/employees', { code: 'x', name: 'x', email: 'x@x.com', joinDate: '2027-01-01' })).status === 403);
  const hol = await fatima.post('/api/holidays', { date: '2027-03-12', name: 'Eid Al Fitr (if Ramadan has 30 days)', tentative: true });
  check('HR adds holiday', hol.status === 201);
  p = await jibin.post('/api/requests/preview', { leaveTypeId: types.AL, startDate: '2027-03-08', endDate: '2027-03-12' });
  check('Eid days skipped in count (Mar 8–12 → 1 day)', p.data.days === 1, p.data.days);
  check('only HR Manager/Admin change settings', (await fatima.call('PUT', '/api/settings', { probationMonths: 3 })).status === 403);
  const accrual = await priyaSetup.call('PUT', '/api/settings', { alDaysPerMonth: 3 });
  check('admin can set monthly annual-leave accrual', accrual.data.alDaysPerMonth === 3, accrual.data);
  const monthly = (await priyaSetup.get(`/api/balances?asOf=2027-06-07&employeeId=${users['10006']}`)).data.rows[0].balances.find((b: any) => b.code === 'AL');
  check('3 days accrue for each of 5 completed months', monthly.entitlement === 18, monthly);
  const upfront = await priyaSetup.call('PUT', '/api/settings', { alAccrualMode: 'UPFRONT' });
  check('upfront entitlement is monthly amount × 12', upfront.data.alDaysPerMonth === 3, upfront.data);
  const fullYear = (await priyaSetup.get(`/api/balances?asOf=2027-01-01&employeeId=${users['10006']}`)).data.rows[0].balances.find((b: any) => b.code === 'AL');
  check('upfront balance includes 36 days plus 3 carried days', fullYear.entitlement === 39, fullYear);

  console.log('\nApproval workflow set by admin');
  const gmW = await as('10001'); // GM
  const omarW = await as('10005'); // Ayesha's and Rahul's HOD
  const ayeshaW = await as('10009');
  const rahul = await as('10010');
  let wf = await priyaSetup.call('PUT', '/api/settings', { stages: ['GM', 'HOD'] });
  check('admin sets custom order GM → HOD', JSON.stringify(wf.data.stages) === '["GM","HOD"]', wf.data.stages);
  check('only HR Manager/Admin change the workflow', (await fatima.call('PUT', '/api/settings', { stages: ['HR'] })).status === 403);
  check('workflow needs at least one stage', (await priyaSetup.call('PUT', '/api/settings', { stages: [] })).status === 400);
  let wr = await ayeshaW.post('/api/requests', { leaveTypeId: types.AL, startDate: '2027-05-10', endDate: '2027-05-10' });
  check('new request starts at first stage (GM)', wr.data.currentStage === 'GM', wr.data);
  check('HOD cannot act before GM', (await omarW.post(`/api/requests/${wr.data.id}/approve`, {})).status === 403);
  wr = await gmW.post(`/api/requests/${wr.data.id}/approve`, {});
  check('after GM it goes to HOD', wr.data.currentStage === 'HOD' && wr.data.status === 'PENDING', wr.data);
  wr = await omarW.post(`/api/requests/${wr.data.id}/approve`, {});
  check('approved after the last stage', wr.data.status === 'APPROVED', wr.data);

  wf = await priyaSetup.call('PUT', '/api/settings', { stages: ['HOD', 'HR', 'HR_MANAGER', 'GM'] });
  let mid = await rahul.post('/api/requests', { leaveTypeId: types.AL, startDate: '2027-05-11', endDate: '2027-05-11' });
  mid = await omarW.post(`/api/requests/${mid.data.id}/approve`, {});
  check('pending request reaches HR', mid.data.currentStage === 'HR', mid.data);
  await priyaSetup.call('PUT', '/api/settings', { stages: ['GM', 'HOD', 'HR', 'HR_MANAGER'] });
  mid = await fatima.post(`/api/requests/${mid.data.id}/approve`, {});
  check('reorder mid-way: next is GM (not yet done), not HR Manager', mid.data.currentStage === 'GM', mid.data);
  mid = await gmW.post(`/api/requests/${mid.data.id}/approve`, {});
  check('then HR Manager (HOD already done, not repeated)', mid.data.currentStage === 'HR_MANAGER', mid.data);
  await priyaSetup.call('PUT', '/api/settings', { stages: ['HOD', 'HR', 'HR_MANAGER', 'GM'] });

  console.log('\nLeave types added by admin');
  const ft = await priyaSetup.post('/api/leave-types', { name: 'Festival Leave', code: 'fl', annualDays: 2, paid: true, countMode: 'WORKING', description: 'Own festival' });
  check('admin adds Festival Leave (code upper-cased)', ft.status === 201 && ft.data.code === 'FL' && ft.data.annualDays === 2, ft.data);
  check('duplicate code refused', (await priyaSetup.post('/api/leave-types', { name: 'Again', code: 'FL' })).status === 409);
  check('built-in codes SL/ML are reserved', (await priyaSetup.post('/api/leave-types', { name: 'X', code: 'SL' })).status === 400);
  check('HR cannot add leave types', (await fatima.post('/api/leave-types', { name: 'Y', code: 'YY' })).status === 403);
  check('new type offered to staff', (await jibin.get('/api/leave-types')).data.some((t: any) => t.code === 'FL'));
  p = await jibin.post('/api/requests/preview', { leaveTypeId: ft.data.id, startDate: '2027-10-25', endDate: '2027-10-27' });
  check('festival leave: 3 days → 2 paid + 1 LOP (2-day allowance)', p.data.days === 3 && p.data.fullPayDays === 2 && p.data.unpaidDays === 1, p.data);
  const fb = (await jibin.get('/api/balances?scope=mine&asOf=2027-10-01')).data.rows[0].balances.find((x: any) => x.code === 'FL');
  check('festival leave balance shows 2 days', fb && fb.available === 2, fb);
  const off = await priyaSetup.call('PATCH', `/api/leave-types/${ft.data.id}`, { active: false });
  check('admin can switch a type off', off.data.active === false && !(await jibin.get('/api/leave-types')).data.some((t: any) => t.code === 'FL'));

  console.log('\n/admin password sign-in');
  const cfg = (await anon.get('/api/auth/config')).data;
  const adminPw = process.env.ADMIN_PASSWORD;
  if (!adminPw) {
    check('admin sign-in off without ADMIN_PASSWORD', cfg.adminLogin === false, cfg);
    check('admin-login refused when off', (await new Client().post('/api/auth/admin-login', { password: 'x' })).status === 404);
  } else {
    check('admin sign-in on', cfg.adminLogin === true, cfg);
    const adm = new Client();
    check('wrong password refused', (await adm.post('/api/auth/admin-login', { password: 'wrong-password' })).status === 401);
    check('needs the CSRF header', (await adm.call('POST', '/api/auth/admin-login', { password: adminPw }, {})).status === 403);
    check('right password signs in', (await adm.post('/api/auth/admin-login', { password: adminPw })).status === 200);
    const me = (await adm.get('/api/me')).data;
    check('signed in as system admin with setup rights', me.isSystemAdmin === true && me.canManageSetup && me.canManagePeople, me);
    const staff = (await adm.get('/api/employees')).data;
    check('admin account hidden from employee list', staff.length > 0 && !staff.some((e: any) => e.code === '__ADMIN__'), staff.length);
    check('hidden from dev user list too', !(await anon.get('/api/auth/dev-users')).data.some((u: any) => u.code === '__ADMIN__'));
    const bal = (await adm.get('/api/balances')).data.rows;
    check('hidden from balances', !bal.some((r: any) => r.employee.code === '__ADMIN__'));
    check('admin account cannot apply for itself', (await adm.post('/api/requests/preview', { leaveTypeId: types.AL, startDate: '2027-06-01', endDate: '2027-06-01' })).status === 400);
    const onBehalf = await adm.post('/api/requests/preview', { employeeId: users['10007'], leaveTypeId: types.AL, startDate: '2027-06-01', endDate: '2027-06-01' });
    check('admin can apply on behalf of an employee', onBehalf.status === 200, onBehalf.data);
    const hodSet = await adm.call('PATCH', `/api/employees/${users['10010']}`, { hodId: users['10004'] });
    check('admin sets a manager (HOD)', hodSet.status === 200 && hodSet.data.hodName === 'Anil Kumar', hodSet.data);
    await adm.call('PATCH', `/api/employees/${users['10010']}`, { hodId: users['10005'] });
    const roleSet = await adm.call('PATCH', `/api/employees/${users['10007']}`, { roles: ['EMPLOYEE', 'HR'] });
    check('admin assigns a role', roleSet.status === 200 && roleSet.data.roles.includes('HR'), roleSet.data);
    await adm.call('PATCH', `/api/employees/${users['10007']}`, { roles: ['EMPLOYEE'] });
    const awf = await adm.call('PUT', '/api/settings', { stages: ['HR', 'HOD'] });
    check('admin edits the workflow', JSON.stringify(awf.data.stages) === '["HR","HOD"]', awf.data);
    await adm.call('PUT', '/api/settings', { stages: ['HOD', 'HR', 'HR_MANAGER', 'GM'] });
    const meId = me.id;
    check('admin account itself cannot be edited', (await adm.call('PATCH', `/api/employees/${meId}`, { name: 'x' })).status === 400);
    check('cannot be chosen as someone\'s HOD', (await adm.call('PATCH', `/api/employees/${users['10010']}`, { hodId: meId })).status === 400);
    const att = new Client();
    for (let i = 0; i < 5; i++) await att.post('/api/auth/admin-login', { password: `guess-${i}` });
    const locked = await att.post('/api/auth/admin-login', { password: adminPw });
    check('locked after 5 wrong tries (even with right password)', locked.status === 429, locked);
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
