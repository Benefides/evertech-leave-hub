export type Role = 'EMPLOYEE' | 'HOD' | 'HR' | 'HR_MANAGER' | 'GM' | 'ADMIN';
export type Status = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
export type Stage = 'HOD' | 'HR' | 'HR_MANAGER' | 'GM';
export type HalfDay = 'NONE' | 'FIRST_HALF' | 'SECOND_HALF';

export interface Me {
  id: number; code: string; name: string; email: string; department: string | null; designation: string | null;
  gender: 'MALE' | 'FEMALE' | null; joinDate: string; probationEnds: string; inProbation: boolean; roles: Role[];
  hodName: string | null; hasTeam: boolean; seesAll: boolean; canManagePeople: boolean; canManageSetup: boolean;
  canApplyForOthers: boolean; isSystemAdmin: boolean; isApprover: boolean; waitingForMe: number;
  settings: { companyName: string; weekendDays: number[]; leaveYear: string };
}

export interface LeaveType {
  id: number; code: string; name: string; color: string; countMode: 'WORKING' | 'CALENDAR';
  annualDays: number | null; accrues: boolean; paid: boolean; allowDuringProbation: boolean;
  requiresDocument: boolean; minServiceMonths: number; gender: 'MALE' | 'FEMALE' | null;
  oncePerEmployment: boolean; description: string | null; sortOrder: number; active: boolean;
}

export interface Balance {
  leaveTypeId: number; code: string; name: string; color: string; entitlement: number | null;
  fullYear: number | null; openingBalance: number; used: number; pending: number; unpaid: number;
  available: number | null; note?: string;
}

export interface LeaveRequest {
  id: number; number: string;
  employee: { id: number; name: string; code: string; department: string | null; designation: string | null; hod: string | null };
  leaveType: { id: number; code: string; name: string; color: string };
  startDate: string; endDate: string; halfDay: HalfDay; days: number;
  fullPayDays: number; halfPayDays: number; unpaidDays: number;
  reason: string | null; contactWhileAway: string | null; handoverTo: string | null;
  status: Status; currentStage: Stage | null; currentStageLabel: string | null; warnings: string[];
  createdBy: string | null; createdAt: string;
  history: Array<{ stage: Stage | null; stageLabel: string | null; decision: string; actor: string | null; comment: string | null; at: string }>;
  attachments: Array<{ id: number; fileName: string; size: number }>;
  can: { act: boolean; editSplit: boolean; cancel: boolean; attach: boolean };
  currentApprovers?: string[];
  check?: {
    balance: Balance;
    suggested: { fullPayDays: number; halfPayDays: number; unpaidDays: number };
    warnings: string[];
    probationEnds: string;
  };
}

export interface Stats {
  total: number; pending: number; approved: number; rejected: number; cancelled: number;
  waitingForMe: number; onLeaveToday: number;
}

export interface Employee {
  id: number; code: string; name: string; email: string; company: string; department: string | null;
  designation: string | null; gender: 'MALE' | 'FEMALE' | null; joinDate: string; probationMonths: number | null;
  probationEnds: string; inProbation: boolean; roles: Role[]; hodId: number | null; hodName: string | null;
  alOpeningBalance: number; alOpeningYear: number | null; active: boolean; ssoLinked: boolean;
}

export interface Holiday { id: number; date: string; name: string; tentative: boolean }

export interface Settings {
  companyName: string; leaveYearStartMonth: number; weekendDays: number[]; probationMonths: number;
  alAccrualMode: 'MONTHLY' | 'UPFRONT'; alDaysPerMonth: number; alMaxCarryForward: number | null; stages: Stage[]; alNoticeDays: number;
  stageLabels: Record<Stage, string>;
}

export interface Evaluation {
  days: number; fullPayDays: number; halfPayDays: number; unpaidDays: number;
  warnings: string[]; errors: string[]; balance: Balance; probationEnds: string; firstStage: string | null;
}
