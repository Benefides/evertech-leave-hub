// Approval chain: HOD -> HR -> HR Manager -> GM (configurable in Settings).
// A stage is skipped when nobody other than the applicant can approve it.

import type { Employee, LeaveRequest, Role, Stage } from '@prisma/client';
import { prisma } from './db.js';
import type { CompanySettings } from './settings.js';

export const STAGE_LABEL: Record<Stage, string> = {
  HOD: 'Head of Department',
  HR: 'HR',
  HR_MANAGER: 'HR Manager',
  GM: 'General Manager',
};

export const ALL_ACCESS_ROLES: Role[] = ['HR', 'HR_MANAGER', 'GM', 'ADMIN'];
export const HR_ROLES: Role[] = ['HR', 'HR_MANAGER'];

export const hasRole = (u: Pick<Employee, 'roles'>, ...roles: Role[]) => u.roles.some((r) => roles.includes(r));

type Applicant = Pick<Employee, 'id' | 'hodId'>;

/** People who can approve `stage` for this applicant. */
export async function approversFor(stage: Stage, applicant: Applicant): Promise<Employee[]> {
  if (stage === 'HOD') {
    if (!applicant.hodId || applicant.hodId === applicant.id) return [];
    const hod = await prisma.employee.findFirst({ where: { id: applicant.hodId, active: true } });
    return hod ? [hod] : [];
  }
  return prisma.employee.findMany({
    where: { active: true, isSystem: false, roles: { has: stage as Role }, id: { not: applicant.id } },
    orderBy: { name: 'asc' },
  });
}

/**
 * The next stage with at least one approver: the first stage in the current chain that this
 * request has not been through yet. `done` lists stages already approved or skipped, and `from`
 * is the stage being approved now. Going by "not done yet" (not "after `from`") keeps pending
 * requests right when an admin reorders or changes the chain while they are in progress.
 */
export async function nextStage(
  from: Stage | null, applicant: Applicant, s: CompanySettings, done: Stage[] = [],
): Promise<{ stage: Stage | null; skipped: Stage[] }> {
  const passed = new Set<Stage>(from ? [...done, from] : done);
  const skipped: Stage[] = [];
  for (const st of s.stages) {
    if (passed.has(st)) continue;
    if ((await approversFor(st, applicant)).length > 0) return { stage: st, skipped };
    skipped.push(st);
  }
  return { stage: null, skipped };
}

export function canAct(
  user: Employee, req: Pick<LeaveRequest, 'status' | 'currentStage' | 'employeeId'>, applicant: Applicant,
): boolean {
  if (req.status !== 'PENDING' || !req.currentStage) return false;
  if (user.id === req.employeeId) return false; // nobody approves their own leave
  if (req.currentStage === 'HOD') return applicant.hodId === user.id;
  return user.roles.includes(req.currentStage as Role);
}

export function canView(user: Employee, applicant: Applicant): boolean {
  return user.id === applicant.id || applicant.hodId === user.id || hasRole(user, ...ALL_ACCESS_ROLES);
}

/** Prisma filter for requests waiting on this user. */
export function waitingForWhere(user: Employee) {
  const or: object[] = [{ currentStage: 'HOD', employee: { hodId: user.id } }];
  for (const st of ['HR', 'HR_MANAGER', 'GM'] as Stage[]) {
    if (user.roles.includes(st as Role)) or.push({ currentStage: st });
  }
  return { status: 'PENDING' as const, employeeId: { not: user.id }, OR: or };
}

/** Prisma filter for requests the user may see. */
export function visibleWhere(user: Employee) {
  if (hasRole(user, ...ALL_ACCESS_ROLES)) return {};
  return { OR: [{ employeeId: user.id }, { employee: { hodId: user.id } }] };
}
