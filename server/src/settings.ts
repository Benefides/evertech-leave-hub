import { prisma } from './db.js';
import type { Stage } from '@prisma/client';

export interface CompanySettings {
  companyName: string;
  /** Leave year starts on this month (1 = January). */
  leaveYearStartMonth: number;
  /** JS day numbers that are weekend: 0 = Sunday ... 6 = Saturday */
  weekendDays: number[];
  probationMonths: number;
  /** MONTHLY: AL earned per completed month. UPFRONT: full year available on day one. */
  alAccrualMode: 'MONTHLY' | 'UPFRONT';
  alDaysPerMonth: number;
  /** Most AL days carried into a new leave year. null = no cap. */
  alMaxCarryForward: number | null;
  /** Approval stages in order. A stage with no available approver is skipped. */
  stages: Stage[];
  /** Days of notice expected for annual leave; shorter notice gives a warning only. */
  alNoticeDays: number;
}

export const DEFAULT_SETTINGS: CompanySettings = {
  companyName: 'Evertech',
  leaveYearStartMonth: 1,
  weekendDays: [0, 6],
  probationMonths: 6,
  alAccrualMode: 'MONTHLY',
  alDaysPerMonth: 2.5,
  alMaxCarryForward: null,
  stages: ['HOD', 'HR', 'HR_MANAGER', 'GM'],
  alNoticeDays: 14,
};

export async function getSettings(): Promise<CompanySettings> {
  const rows = await prisma.setting.findMany();
  const s: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const r of rows) if (r.key in DEFAULT_SETTINGS) s[r.key] = r.value;
  if (!rows.some((r) => r.key === 'alDaysPerMonth')) {
    const previousAnnualRate = rows.find((r) => r.key === 'alDaysPerYear')?.value;
    if (typeof previousAnnualRate === 'number') s.alDaysPerMonth = previousAnnualRate / 12;
  }
  return s as unknown as CompanySettings;
}

export async function saveSettings(patch: Partial<CompanySettings>): Promise<CompanySettings> {
  for (const [key, value] of Object.entries(patch)) {
    if (!(key in DEFAULT_SETTINGS) || value === undefined) continue;
    await prisma.setting.upsert({
      where: { key },
      create: { key, value: value as never },
      update: { value: value as never },
    });
  }
  return getSettings();
}
