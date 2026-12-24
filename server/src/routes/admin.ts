// Employees, holidays, leave types, settings, balances and calendar.

import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import type { Employee, Prisma, Role } from '@prisma/client';
import { prisma } from '../db.js';
import { getSettings, saveSettings } from '../settings.js';
import { addDays, parseISODate, toISODate, todayUTC } from '../dates.js';
import { allBalances, inProbation, leaveYearBounds, probationEnd } from '../rules.js';
import { ALL_ACCESS_ROLES, canView, hasRole, STAGE_LABEL, waitingForWhere } from '../workflow.js';

export const adminRouter = Router();

const HttpError = (status: number, message: string) => Object.assign(new Error(message), { status });
const need = (u: Employee, ...roles: Role[]) => {
  if (!hasRole(u, ...roles)) throw HttpError(403, 'You do not have access to this.');
};
const MANAGE_PEOPLE: Role[] = ['HR', 'HR_MANAGER', 'ADMIN'];
const MANAGE_SETUP: Role[] = ['HR_MANAGER', 'ADMIN'];

function empDTO(e: Employee & { hod?: { id: number; name: string } | null }, s: Awaited<ReturnType<typeof getSettings>>) {
  return {
    id: e.id, code: e.code, name: e.name, email: e.email, company: e.company, department: e.department,
    designation: e.designation, gender: e.gender, joinDate: toISODate(e.joinDate), probationMonths: e.probationMonths,
    probationEnds: toISODate(probationEnd(e, s)), inProbation: inProbation(e, todayUTC(), s),
    roles: e.roles, hodId: e.hodId, hodName: e.hod?.name ?? null, alOpeningBalance: Number(e.alOpeningBalance), alOpeningYear: e.alOpeningYear,
    active: e.active, ssoLinked: Boolean(e.entraOid),
  };
}

// ---------- me ----------

adminRouter.get('/api/me', async (req, res) => {
  const u = req.user!;
  const s = await getSettings();
  const full = await prisma.employee.findUnique({ where: { id: u.id }, include: { hod: { select: { id: true, name: true } } } });
  const reports = await prisma.employee.count({ where: { hodId: u.id, active: true } });
  const waiting = await prisma.leaveRequest.count({ where: waitingForWhere(u) });
  res.json({
    ...empDTO(full!, s),
    hasTeam: reports > 0,
    seesAll: hasRole(u, ...ALL_ACCESS_ROLES),
    canManagePeople: hasRole(u, ...MANAGE_PEOPLE),
    canManageSetup: hasRole(u, ...MANAGE_SETUP),
    canApplyForOthers: hasRole(u, 'HR', 'HR_MANAGER', 'ADMIN'),
    isSystemAdmin: u.isSystem,
    isApprover: reports > 0 || hasRole(u, 'HR', 'HR_MANAGER', 'GM'),
    waitingForMe: waiting,
    settings: { companyName: s.companyName, weekendDays: s.weekendDays, leaveYear: leaveYearBounds(todayUTC(), s).label },
  });
});

// ---------- leave types ----------

adminRouter.get('/api/leave-types', async (req, res) => {
  const all = req.query.all === '1' && hasRole(req.user!, ...MANAGE_SETUP);
  const types = await prisma.leaveType.findMany({ where: all ? {} : { active: true }, orderBy: { sortOrder: 'asc' } });
  res.json(types.map((t) => ({ ...t, annualDays: t.annualDays == null ? null : Number(t.annualDays) })));
});

const typeBody = z.object({
  name: z.string().min(1).max(60).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  countMode: z.enum(['WORKING', 'CALENDAR']).optional(),
  annualDays: z.number().min(0).max(366).nullable().optional(),
  paid: z.boolean().optional(),
  allowDuringProbation: z.boolean().optional(),
  requiresDocument: z.boolean().optional(),
  minServiceMonths: z.number().int().min(0).max(120).optional(),
  description: z.string().max(500).nullable().optional(),
  gender: z.enum(['MALE', 'FEMALE']).nullable().optional(),
  oncePerEmployment: z.boolean().optional(),
  active: z.boolean().optional(),
});

// SL and ML carry the UAE pay bands in rules.ts, so a new type must not take those codes.
const RESERVED_TYPE_CODES = ['SL', 'ML'];
const newTypeBody = typeBody.extend({
  name: z.string().trim().min(1).max(60),
  code: z.string().trim().toUpperCase().regex(/^[A-Z][A-Z0-9]{1,7}$/, 'Code: 2–8 letters or digits, starting with a letter'),
});

const typeDTO = (t: { annualDays: Prisma.Decimal | null }) => ({ ...t, annualDays: t.annualDays == null ? null : Number(t.annualDays) });

adminRouter.post('/api/leave-types', async (req, res) => {
  need(req.user!, ...MANAGE_SETUP);
  const b = newTypeBody.parse(req.body);
  if (RESERVED_TYPE_CODES.includes(b.code)) throw HttpError(400, `Code ${b.code} is reserved for a built-in leave type.`);
  if (await prisma.leaveType.findUnique({ where: { code: b.code } })) throw HttpError(409, `A leave type with code ${b.code} already exists.`);
  const last = await prisma.leaveType.aggregate({ _max: { sortOrder: true } });
  const t = await prisma.leaveType.create({ data: { ...b, sortOrder: (last._max.sortOrder ?? 0) + 1 } });
  res.status(201).json(typeDTO(t));
});

adminRouter.patch('/api/leave-types/:id', async (req, res) => {
  need(req.user!, ...MANAGE_SETUP);
  const data = typeBody.parse(req.body);
  const t = await prisma.leaveType.update({ where: { id: Number(req.params.id) }, data });
  res.json({ ...t, annualDays: t.annualDays == null ? null : Number(t.annualDays) });
});

// ---------- settings ----------

adminRouter.get('/api/settings', async (_req, res) => {
  res.json({ ...(await getSettings()), stageLabels: STAGE_LABEL });
});

const settingsBody = z.object({
  companyName: z.string().min(1).max(80).optional(),
  leaveYearStartMonth: z.number().int().min(1).max(12).optional(),
  weekendDays: z.array(z.number().int().min(0).max(6)).max(3).optional(),
  probationMonths: z.number().int().min(0).max(12).optional(),
  alAccrualMode: z.enum(['MONTHLY', 'UPFRONT']).optional(),
  alDaysPerMonth: z.number().min(0).max(5).optional(),
  alMaxCarryForward: z.number().min(0).max(120).nullable().optional(),
  stages: z.array(z.enum(['HOD', 'HR', 'HR_MANAGER', 'GM'])).min(1).optional(),
  alNoticeDays: z.number().int().min(0).max(90).optional(),
});

adminRouter.put('/api/settings', async (req, res) => {
  need(req.user!, ...MANAGE_SETUP);
  const patch = settingsBody.parse(req.body);
  if (patch.stages) patch.stages = [...new Set(patch.stages)]; // admin's order, no duplicates
  res.json(await saveSettings(patch));
});

// ---------- holidays ----------

adminRouter.get('/api/holidays', async (req, res) => {
  const year = Number(req.query.year ?? todayUTC().getUTCFullYear());
  const rows = await prisma.holiday.findMany({
    where: { date: { gte: new Date(Date.UTC(year, 0, 1)), lte: new Date(Date.UTC(year, 11, 31)) } },
    orderBy: { date: 'asc' },
  });
  res.json(rows.map((h) => ({ id: h.id, date: toISODate(h.date), name: h.name, tentative: h.tentative })));
});

const holidayBody = z.object({
  date: z.string(),
  endDate: z.string().optional(),
  name: z.string().min(1).max(100),
  tentative: z.boolean().default(false),
});

adminRouter.post('/api/holidays', async (req, res) => {
  need(req.user!, ...MANAGE_PEOPLE);
  const b = holidayBody.parse(req.body);
  const start = parseISODate(b.date);
  const end = b.endDate ? parseISODate(b.endDate) : start;
  if (end < start || (end.getTime() - start.getTime()) / 86_400_000 > 10) throw HttpError(400, 'Choose a range of up to 10 days.');
  const out = [];
  for (let d = start; d <= end; d = addDays(d, 1)) {
    out.push(await prisma.holiday.upsert({
      where: { date: d }, create: { date: d, name: b.name, tentative: b.tentative }, update: { name: b.name, tentative: b.tentative },
    }));
  }
  res.status(201).json(out.map((h) => ({ id: h.id, date: toISODate(h.date), name: h.name, tentative: h.tentative })));
});

adminRouter.patch('/api/holidays/:id', async (req, res) => {
  need(req.user!, ...MANAGE_PEOPLE);
  const b = holidayBody.partial().parse(req.body);
  const h = await prisma.holiday.update({
    where: { id: Number(req.params.id) },
    data: { ...(b.date ? { date: parseISODate(b.date) } : {}), ...(b.name ? { name: b.name } : {}), ...(b.tentative != null ? { tentative: b.tentative } : {}) },
  });
  res.json({ id: h.id, date: toISODate(h.date), name: h.name, tentative: h.tentative });
});

adminRouter.delete('/api/holidays/:id', async (req, res) => {
  need(req.user!, ...MANAGE_PEOPLE);
  await prisma.holiday.delete({ where: { id: Number(req.params.id) } });
  res.json({ ok: true });
});

// ---------- employees ----------

adminRouter.get('/api/employees', async (req, res) => {
  const u = req.user!;
  const s = await getSettings();
  const includeInactive = req.query.inactive === '1';
  const where: Prisma.EmployeeWhereInput = {
    isSystem: false,
    ...(includeInactive ? {} : { active: true }),
    ...(hasRole(u, ...ALL_ACCESS_ROLES) ? {} : { OR: [{ id: u.id }, { hodId: u.id }] }),
  };
  const rows = await prisma.employee.findMany({ where, include: { hod: { select: { id: true, name: true } } }, orderBy: { name: 'asc' } });
  res.json(rows.map((e) => empDTO(e, s)));
});

const roleEnum = z.enum(['EMPLOYEE', 'HOD', 'HR', 'HR_MANAGER', 'GM', 'ADMIN']);
const empBody = z.object({
  code: z.string().min(1).max(20),
  name: z.string().min(1).max(100),
  email: z.string().email().transform((e) => e.toLowerCase()),
  company: z.string().max(100).optional(),
  department: z.string().max(80).nullable().optional(),
  designation: z.string().max(80).nullable().optional(),
  gender: z.enum(['MALE', 'FEMALE']).nullable().optional(),
  joinDate: z.string(),
  probationMonths: z.number().int().min(0).max(12).nullable().optional(),
  roles: z.array(roleEnum).default(['EMPLOYEE']),
  hodId: z.number().int().nullable().optional(),
  alOpeningBalance: z.number().min(-60).max(200).default(0),
  alOpeningYear: z.number().int().min(2000).max(2100).nullable().optional(),
  active: z.boolean().optional(),
});

function empData(b: Partial<z.infer<typeof empBody>>, defaultOpeningYear?: number) {
  const { joinDate, roles, ...rest } = b;
  return {
    ...rest,
    ...(defaultOpeningYear && b.alOpeningYear == null && b.alOpeningBalance != null ? { alOpeningYear: defaultOpeningYear } : {}),
    ...(joinDate ? { joinDate: parseISODate(joinDate) } : {}),
    ...(roles ? { roles: [...new Set<Role>(['EMPLOYEE', ...roles])] } : {}),
  };
}

adminRouter.post('/api/employees', async (req, res) => {
  need(req.user!, ...MANAGE_PEOPLE);
  const b = empBody.parse(req.body);
  if (b.roles.includes('ADMIN') && !hasRole(req.user!, 'ADMIN')) throw HttpError(403, 'Only an admin can grant admin access.');
  if (b.hodId) await assertRealEmployee(b.hodId);
  const e = await prisma.employee.create({ data: empData(b, await currentYearStart()) as Prisma.EmployeeUncheckedCreateInput, include: { hod: { select: { id: true, name: true } } } });
  res.status(201).json(empDTO(e, await getSettings()));
});

adminRouter.patch('/api/employees/:id', async (req, res) => {
  const u = req.user!;
  need(u, ...MANAGE_PEOPLE);
  const id = Number(req.params.id);
  const b = empBody.partial().parse(req.body);
  const current = await prisma.employee.findUniqueOrThrow({ where: { id } });
  if (current.isSystem) throw HttpError(400, 'The admin account is managed with ADMIN_PASSWORD, not here.');
  if (b.roles && (b.roles.includes('ADMIN') !== current.roles.includes('ADMIN')) && !hasRole(u, 'ADMIN')) {
    throw HttpError(403, 'Only an admin can change admin access.');
  }
  if (b.hodId === id) throw HttpError(400, 'An employee cannot be their own head of department.');
  if (b.hodId) await assertRealEmployee(b.hodId);
  if (id === u.id && b.active === false) throw HttpError(400, 'You cannot deactivate yourself.');
  const e = await prisma.employee.update({ where: { id }, data: empData(b, await currentYearStart()), include: { hod: { select: { id: true, name: true } } } });
  res.json(empDTO(e, await getSettings()));
});

/** Head of department must be a real, active employee (not the /admin account). */
async function assertRealEmployee(id: number) {
  const e = await prisma.employee.findFirst({ where: { id, active: true, isSystem: false } });
  if (!e) throw HttpError(400, 'Head of department not found.');
}

async function currentYearStart() {
  return leaveYearBounds(todayUTC(), await getSettings()).start.getUTCFullYear();
}

// CSV import: code,name,email,department,designation,gender,joinDate,hodCode,roles,alOpeningBalance
const csvUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024 } });

function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

function normalizeDate(v: string): string {
  const t = v.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
  const m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/); // dd/mm/yyyy (UAE format)
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  throw new Error(`Unrecognised date "${v}" (use YYYY-MM-DD or DD/MM/YYYY)`);
}

adminRouter.post('/api/employees/import', csvUpload.single('file'), async (req, res) => {
  need(req.user!, ...MANAGE_PEOPLE);
  if (!req.file) throw HttpError(400, 'Choose a CSV file.');
  const rows = parseCSV(req.file.buffer.toString('utf8').replace(/^\uFEFF/, ''));
  if (rows.length < 2) throw HttpError(400, 'The file has no data rows.');
  const head = rows[0].map((h) => h.trim().toLowerCase().replace(/[^a-z]/g, ''));
  const col = (name: string) => head.indexOf(name);
  for (const required of ['code', 'name', 'email', 'joindate']) {
    if (col(required) < 0) throw HttpError(400, `Missing column "${required}".`);
  }
  const get = (r: string[], name: string) => (col(name) >= 0 ? (r[col(name)] ?? '').trim() : '');
  const results: Array<{ row: number; code: string; status: 'created' | 'updated' | 'error'; message?: string }> = [];
  const hodLinks: Array<{ code: string; hodCode: string }> = [];

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const code = get(r, 'code');
    try {
      const rolesRaw = get(r, 'roles').toUpperCase().split(/[;| ]+/).filter(Boolean).map((x) => x.replace(/[^A-Z_]/g, ''));
      const roles = rolesRaw.filter((x) => roleEnum.options.includes(x as never)) as Role[];
      if (roles.includes('ADMIN') && !hasRole(req.user!, 'ADMIN')) throw new Error('Only an admin can grant admin access.');
      const gender = get(r, 'gender').toUpperCase();
      const b = empBody.parse({
        code, name: get(r, 'name'), email: get(r, 'email'),
        department: get(r, 'department') || null, designation: get(r, 'designation') || null,
        gender: gender.startsWith('F') ? 'FEMALE' : gender.startsWith('M') ? 'MALE' : null,
        joinDate: normalizeDate(get(r, 'joindate')),
        roles: roles.length ? roles : ['EMPLOYEE'],
        alOpeningBalance: get(r, 'alopeningbalance') ? Number(get(r, 'alopeningbalance')) : 0,
        ...(get(r, 'company') ? { company: get(r, 'company') } : {}),
      });
      const existing = await prisma.employee.findUnique({ where: { code } });
      if (existing?.isSystem) throw new Error('This code is reserved for the admin account.');
      const y = await currentYearStart();
      if (existing) await prisma.employee.update({ where: { code }, data: empData(b, y) });
      else await prisma.employee.create({ data: empData(b, y) as Prisma.EmployeeUncheckedCreateInput });
      results.push({ row: i + 1, code, status: existing ? 'updated' : 'created' });
      if (get(r, 'hodcode')) hodLinks.push({ code, hodCode: get(r, 'hodcode') });
    } catch (e) {
      const msg = e instanceof z.ZodError ? e.issues.map((x) => `${x.path.join('.')}: ${x.message}`).join('; ') : (e as Error).message;
      results.push({ row: i + 1, code, status: 'error', message: msg });
    }
  }
  for (const l of hodLinks) {
    const hod = await prisma.employee.findUnique({ where: { code: l.hodCode } });
    const row = results.find((x) => x.code === l.code)!;
    if (!hod || hod.isSystem) { row.message = `HOD code ${l.hodCode} not found`; continue; }
    if (hod.code === l.code) continue;
    await prisma.employee.update({ where: { code: l.code }, data: { hodId: hod.id } });
  }
  res.json({ results });
});

// ---------- balances ----------

adminRouter.get('/api/balances', async (req, res) => {
  const u = req.user!;
  const s = await getSettings();
  const asOf = req.query.asOf ? parseISODate(String(req.query.asOf)) : todayUTC();
  const where: Prisma.EmployeeWhereInput = { active: true, isSystem: false };
  if (req.query.employeeId) where.id = Number(req.query.employeeId);
  if (!hasRole(u, ...ALL_ACCESS_ROLES)) where.OR = [{ id: u.id }, { hodId: u.id }];
  if (req.query.scope === 'mine') where.id = u.id;
  if (req.query.q) {
    const t = String(req.query.q);
    where.AND = [{ OR: [{ name: { contains: t, mode: 'insensitive' } }, { code: { contains: t, mode: 'insensitive' } }] }];
  }
  const emps = await prisma.employee.findMany({ where, orderBy: { name: 'asc' } });
  const out = [];
  for (const e of emps) {
    out.push({
      employee: { id: e.id, name: e.name, code: e.code, department: e.department, joinDate: toISODate(e.joinDate) },
      inProbation: inProbation(e, asOf, s),
      probationEnds: toISODate(probationEnd(e, s)),
      balances: await allBalances(e, asOf, s),
    });
  }
  res.json({ asOf: toISODate(asOf), leaveYear: leaveYearBounds(asOf, s).label, rows: out });
});

// ---------- calendar ----------

adminRouter.get('/api/calendar', async (req, res) => {
  const u = req.user!;
  const month = String(req.query.month ?? toISODate(todayUTC()).slice(0, 7));
  if (!/^\d{4}-\d{2}$/.test(month)) throw HttpError(400, 'month must be YYYY-MM');
  const start = parseISODate(`${month}-01`);
  const end = addDays(new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1)), -1);
  const department = req.query.department ? String(req.query.department) : undefined;
  const rows = await prisma.leaveRequest.findMany({
    where: {
      status: { in: ['APPROVED', 'PENDING'] },
      startDate: { lte: end }, endDate: { gte: start },
      ...(department ? { employee: { department } } : {}),
    },
    include: { employee: true, leaveType: true },
    orderBy: { startDate: 'asc' },
  });
  const entries = rows
    .filter((r) => r.status === 'APPROVED' || canView(u, r.employee))
    .map((r) => {
      const full = canView(u, r.employee);
      return {
        id: full ? r.id : null,
        employee: r.employee.name,
        employeeId: r.employee.id,
        department: r.employee.department,
        startDate: toISODate(r.startDate),
        endDate: toISODate(r.endDate),
        halfDay: r.halfDay,
        status: r.status,
        leaveType: full ? r.leaveType.name : 'On leave',
        color: full ? r.leaveType.color : '#8a9a90',
      };
    });
  const holidays = await prisma.holiday.findMany({ where: { date: { gte: start, lte: end } }, orderBy: { date: 'asc' } });
  const departments = (await prisma.employee.findMany({ where: { active: true, department: { not: null } }, distinct: ['department'], select: { department: true } }))
    .map((d) => d.department).filter(Boolean).sort();
  res.json({
    month, entries, departments,
    holidays: holidays.map((h) => ({ date: toISODate(h.date), name: h.name, tentative: h.tentative })),
    weekendDays: (await getSettings()).weekendDays,
  });
});
