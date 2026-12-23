// Leave rules: day counting, service, balances and the paid / half-pay /
// unpaid split that HR sees as a suggestion.

import type { Employee, LeaveType, HalfDay, Prisma } from '@prisma/client';
import { prisma } from './db.js';
import type { CompanySettings } from './settings.js';
import {
  addDays, addMonths, completedMonths, eachDay, maxDate, toISODate, todayUTC,
} from './dates.js';

const n = (v: Prisma.Decimal | number | null | undefined) => (v == null ? 0 : Number(v));
const round2 = (v: number) => Math.round(v * 100) / 100;

// ---------- Calendar ----------

export function leaveYearBounds(d: Date, s: CompanySettings): { start: Date; end: Date; label: string } {
  const m = s.leaveYearStartMonth - 1;
  const y = d.getUTCMonth() >= m ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  const start = new Date(Date.UTC(y, m, 1));
  const end = addDays(addMonths(start, 12), -1);
  const label = m === 0 ? String(y) : `${y}-${String(y + 1).slice(2)}`;
  return { start, end, label };
}

export async function holidaySet(from: Date, to: Date): Promise<Set<string>> {
  const rows = await prisma.holiday.findMany({ where: { date: { gte: from, lte: to } } });
  return new Set(rows.map((h) => toISODate(h.date)));
}

export function isNonWorkingDay(d: Date, s: CompanySettings, holidays: Set<string>): boolean {
  return s.weekendDays.includes(d.getUTCDay()) || holidays.has(toISODate(d));
}

export function countLeaveDays(
  start: Date, end: Date, type: Pick<LeaveType, 'countMode'>, halfDay: HalfDay,
  s: CompanySettings, holidays: Set<string>,
): number {
  if (end < start) return 0;
  if (halfDay !== 'NONE') {
    // Half days are single-day requests only.
    if (start.getTime() !== end.getTime()) return 0;
    if (type.countMode === 'WORKING' && isNonWorkingDay(start, s, holidays)) return 0;
    return 0.5;
  }
  const days = eachDay(start, end);
  if (type.countMode === 'CALENDAR') return days.length;
  return days.filter((d) => !isNonWorkingDay(d, s, holidays)).length;
}

// ---------- Service ----------

export function probationEnd(emp: Pick<Employee, 'joinDate' | 'probationMonths'>, s: CompanySettings): Date {
  return addMonths(emp.joinDate, emp.probationMonths ?? s.probationMonths);
}

export function inProbation(emp: Pick<Employee, 'joinDate' | 'probationMonths'>, on: Date, s: CompanySettings) {
  return on < probationEnd(emp, s);
}

// ---------- Usage ----------

interface UsageRow { fullPayDays: number; halfPayDays: number; unpaidDays: number; days: number; status: string }

async function usage(
  employeeId: number, leaveTypeId: number, from: Date | null, to: Date | null, excludeRequestId?: number,
): Promise<{ approved: UsageRow[]; pending: UsageRow[] }> {
  const rows = await prisma.leaveRequest.findMany({
    where: {
      employeeId,
      leaveTypeId,
      status: { in: ['APPROVED', 'PENDING'] },
      ...(from && to ? { startDate: { gte: from, lte: to } } : {}),
      ...(excludeRequestId ? { id: { not: excludeRequestId } } : {}),
    },
    select: { fullPayDays: true, halfPayDays: true, unpaidDays: true, days: true, status: true },
  });
  const mapped = rows.map((r) => ({
    fullPayDays: n(r.fullPayDays), halfPayDays: n(r.halfPayDays), unpaidDays: n(r.unpaidDays),
    days: n(r.days), status: r.status,
  }));
  return {
    approved: mapped.filter((r) => r.status === 'APPROVED'),
    pending: mapped.filter((r) => r.status === 'PENDING'),
  };
}

const sum = (rows: UsageRow[], k: keyof UsageRow) => round2(rows.reduce((a, r) => a + (r[k] as number), 0));

// ---------- Balances ----------

export interface TypeBalance {
  leaveTypeId: number;
  code: string;
  name: string;
  color: string;
  /** Days earned so far this leave year (AL) or the yearly cap; null = no cap */
  entitlement: number | null;
  /** Full-year entitlement for AL (opening + 12 months of accrual) */
  fullYear: number | null;
  openingBalance: number;
  /** Days that used up entitlement (paid + half-pay days) */
  used: number;
  pending: number;
  /** Unpaid days taken under this type */
  unpaid: number;
  available: number | null;
  note?: string;
}

/** AL earned from the start of the leave year (or joining) to `asOf`. */
export function alAccrued(emp: Pick<Employee, 'joinDate'>, asOf: Date, s: CompanySettings) {
  const { start, end } = leaveYearBounds(asOf, s);
  const accrualStart = maxDate(emp.joinDate, start);
  const perMonth = s.alDaysPerMonth;
  const monthsInYear = completedMonths(accrualStart, addDays(end, 1));
  const fullYear = round2(monthsInYear * perMonth);
  if (asOf < accrualStart) return { accrued: 0, fullYear };
  if (s.alAccrualMode === 'UPFRONT') return { accrued: fullYear, fullYear };
  return { accrued: round2(Math.min(completedMonths(accrualStart, asOf) * perMonth, fullYear)), fullYear };
}

/**
 * AL brought forward into the leave year that starts in `startYear`.
 * HR enters the opening balance for one year (alOpeningYear); each later year
 * opens with the previous year's closing balance, capped by alMaxCarryForward.
 */
export async function alOpening(emp: Employee, alTypeId: number, startYear: number, s: CompanySettings): Promise<number> {
  const m = s.leaveYearStartMonth - 1;
  const baseYear = emp.alOpeningYear ?? leaveYearBounds(todayUTC(), s).start.getUTCFullYear();
  if (startYear === baseYear) return n(emp.alOpeningBalance);
  if (startYear < baseYear) return 0;
  const prevStart = new Date(Date.UTC(startYear - 1, m, 1));
  const prevEnd = addDays(new Date(Date.UTC(startYear, m, 1)), -1);
  if (prevEnd < emp.joinDate) return 0;
  const prevOpening = await alOpening(emp, alTypeId, startYear - 1, s);
  const prevAccrual = alAccrued(emp, prevEnd, s).fullYear;
  const u = await usage(emp.id, alTypeId, prevStart, prevEnd);
  const prevUsed = sum(u.approved, 'fullPayDays') + sum(u.approved, 'halfPayDays');
  const closing = round2(prevOpening + prevAccrual - prevUsed);
  if (closing <= 0) return closing; // a negative balance follows the employee
  return s.alMaxCarryForward == null ? closing : Math.min(closing, s.alMaxCarryForward);
}

export async function balanceFor(
  emp: Employee, type: LeaveType, asOf: Date, s: CompanySettings, excludeRequestId?: number,
): Promise<TypeBalance> {
  const { start, end } = leaveYearBounds(asOf, s);
  const base = { leaveTypeId: type.id, code: type.code, name: type.name, color: type.color };

  if (type.oncePerEmployment) {
    const u = await usage(emp.id, type.id, null, null, excludeRequestId);
    const taken = u.approved.length + u.pending.length > 0;
    const cap = type.annualDays == null ? null : n(type.annualDays);
    return {
      ...base, entitlement: cap, fullYear: cap, openingBalance: 0,
      used: sum(u.approved, 'days'), pending: sum(u.pending, 'days'), unpaid: sum(u.approved, 'unpaidDays'),
      available: taken ? 0 : cap, note: taken ? 'Already used (once per employment)' : 'Once per employment',
    };
  }

  const u = await usage(emp.id, type.id, start, end, excludeRequestId);
  const used = round2(sum(u.approved, 'fullPayDays') + sum(u.approved, 'halfPayDays'));
  const pending = round2(sum(u.pending, 'fullPayDays') + sum(u.pending, 'halfPayDays'));
  const unpaid = round2(sum(u.approved, 'unpaidDays'));

  if (type.accrues) {
    const opening = await alOpening(emp, type.id, start.getUTCFullYear(), s);
    const { accrued, fullYear } = alAccrued(emp, asOf, s);
    return {
      ...base, entitlement: round2(opening + accrued), fullYear: round2(opening + fullYear), openingBalance: opening,
      used, pending, unpaid, available: round2(opening + accrued - used - pending),
    };
  }

  if (type.annualDays == null) {
    return {
      ...base, entitlement: null, fullYear: null, openingBalance: 0,
      used: round2(used + unpaid), pending: round2(pending + sum(u.pending, 'unpaidDays')), unpaid,
      available: null,
    };
  }
  const cap = n(type.annualDays);
  // For tiered types (SL, maternity) every day counts against the yearly cap.
  const allUsed = round2(sum(u.approved, 'days'));
  const allPending = round2(sum(u.pending, 'days'));
  return {
    ...base, entitlement: cap, fullYear: cap, openingBalance: 0,
    used: allUsed, pending: allPending, unpaid, available: round2(cap - allUsed - allPending),
  };
}

export async function allBalances(emp: Employee, asOf: Date, s: CompanySettings) {
  const types = await prisma.leaveType.findMany({ where: { active: true }, orderBy: { sortOrder: 'asc' } });
  const out: TypeBalance[] = [];
  for (const t of types) {
    if (t.gender && emp.gender && t.gender !== emp.gender) continue;
    out.push(await balanceFor(emp, t, asOf, s));
  }
  return out;
}

// ---------- Pay tiers ----------

/** Tiers in order: [days, kind]. Used for sick and maternity leave. */
const TIERS: Record<string, Array<[number, 'full' | 'half' | 'unpaid']>> = {
  SL: [[15, 'full'], [30, 'half'], [45, 'unpaid']],
  ML: [[45, 'full'], [15, 'half']],
};

function splitByTiers(code: string, alreadyUsed: number, days: number) {
  const tiers = TIERS[code];
  let full = 0, half = 0, unpaid = 0, over = 0;
  let pos = alreadyUsed;
  let remaining = days;
  let tierStart = 0;
  for (const [len, kind] of tiers) {
    const tierEnd = tierStart + len;
    if (pos < tierEnd && remaining > 0) {
      const take = Math.min(tierEnd - pos, remaining);
      if (kind === 'full') full += take; else if (kind === 'half') half += take; else unpaid += take;
      pos += take;
      remaining -= take;
    }
    tierStart = tierEnd;
  }
  over = remaining;
  return { full, half, unpaid: unpaid + over, over };
}

// ---------- Evaluate a request ----------

export interface EvaluateInput {
  employee: Employee;
  leaveType: LeaveType;
  startDate: Date;
  endDate: Date;
  halfDay: HalfDay;
  hasDocument: boolean;
  excludeRequestId?: number;
}

export interface Evaluation {
  days: number;
  fullPayDays: number;
  halfPayDays: number;
  unpaidDays: number;
  warnings: string[];
  errors: string[];
  balance: TypeBalance;
  probationEnds: string;
}

export async function evaluateRequest(input: EvaluateInput, s: CompanySettings): Promise<Evaluation> {
  const { employee: emp, leaveType: t, startDate, endDate, halfDay } = input;
  const warnings: string[] = [];
  const errors: string[] = [];

  if (endDate < startDate) errors.push('End date is before start date.');
  if (halfDay !== 'NONE' && startDate.getTime() !== endDate.getTime()) {
    errors.push('A half day must start and end on the same date.');
  }
  const { end: yearEnd } = leaveYearBounds(startDate, s);
  if (endDate > yearEnd) {
    warnings.push(`Runs past the end of the leave year (${toISODate(yearEnd)}); all days are counted in the year it starts.`);
  }

  const holidays = await holidaySet(startDate, endDate);
  const days = errors.length ? 0 : countLeaveDays(startDate, endDate, t, halfDay, s, holidays);
  if (!errors.length && days === 0) errors.push('The selected dates are all weekends or public holidays.');

  if (t.gender && emp.gender && t.gender !== emp.gender) errors.push(`${t.name} is not available for this employee.`);
  if (t.minServiceMonths > 0 && completedMonths(emp.joinDate, startDate) < t.minServiceMonths) {
    errors.push(`${t.name} needs at least ${t.minServiceMonths} months of service.`);
  }
  if (startDate < emp.joinDate) errors.push('Leave cannot start before the joining date.');

  // Overlap with another live request
  const overlap = await prisma.leaveRequest.findFirst({
    where: {
      employeeId: emp.id,
      status: { in: ['PENDING', 'APPROVED'] },
      startDate: { lte: endDate },
      endDate: { gte: startDate },
      ...(input.excludeRequestId ? { id: { not: input.excludeRequestId } } : {}),
    },
    select: { number: true },
  });
  if (overlap) errors.push(`Overlaps with request ${overlap.number}.`);

  const balance = await balanceFor(emp, t, startDate, s, input.excludeRequestId);
  const pEnd = probationEnd(emp, s);
  const probation = startDate < pEnd;

  let full = 0, half = 0, unpaid = 0;

  if (!t.paid) {
    unpaid = days;
  } else if (t.oncePerEmployment && balance.available === 0) {
    errors.push(`${t.name} has already been used.`);
  } else if (probation && !t.allowDuringProbation) {
    unpaid = days;
    warnings.push(`Employee is on probation until ${toISODate(pEnd)}: ${t.name} is unpaid during probation, so all ${days} day(s) are set as unpaid (LOP).`);
  } else if (TIERS[t.code]) {
    const alreadyUsed = round2(balance.used + balance.pending);
    const sp = splitByTiers(t.code, alreadyUsed, days);
    full = sp.full; half = sp.half; unpaid = sp.unpaid;
    if (half > 0) warnings.push(`${half} day(s) fall in the half-pay band (${t.name} used this year: ${alreadyUsed}).`);
    if (sp.over > 0) warnings.push(`Exceeds the ${n(t.annualDays)}-day yearly limit by ${sp.over} day(s); those are unpaid.`);
    else if (unpaid > 0) warnings.push(`${unpaid} day(s) fall in the unpaid band.`);
  } else if (balance.available != null) {
    const avail = Math.max(0, balance.available);
    full = Math.min(days, avail);
    unpaid = round2(days - full);
    if (unpaid > 0) {
      warnings.push(`Only ${avail} day(s) of ${t.name} available on ${toISODate(startDate)}; ${unpaid} day(s) will be loss of pay (LOP).`);
    }
  } else {
    full = days;
  }

  if (t.requiresDocument && !input.hasDocument) {
    warnings.push(`${t.name} needs a supporting document (e.g. a medical certificate). Attach it to the request.`);
  }
  if (t.accrues && s.alNoticeDays > 0) {
    const notice = Math.round((startDate.getTime() - todayUTC().getTime()) / 86_400_000);
    if (notice >= 0 && notice < s.alNoticeDays) warnings.push(`Less than ${s.alNoticeDays} days' notice.`);
    if (notice < 0) warnings.push('Backdated request.');
  }

  return {
    days, fullPayDays: round2(full), halfPayDays: round2(half), unpaidDays: round2(unpaid),
    warnings, errors, balance, probationEnds: toISODate(pEnd),
  };
}

