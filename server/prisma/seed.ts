// Base data: settings, UAE leave types, UAE public holidays and the first admin.
// Run: npm run seed            (safe to run again; it only adds what is missing)
//      npm run seed -- --demo  (also adds demo employees and requests for testing)

import { PrismaClient, type Prisma } from '@prisma/client';
import 'dotenv/config';

const prisma = new PrismaClient();
const d = (s: string) => new Date(`${s}T00:00:00Z`);

// Defaults follow UAE Federal Decree-Law No. 33 of 2021 and its regulations.
// HR can change days, pay and rules on the Settings page.
const LEAVE_TYPES: Prisma.LeaveTypeCreateInput[] = [
  { code: 'AL', name: 'Annual Leave', color: '#3f7d5c', accrues: true, annualDays: 30, countMode: 'WORKING', sortOrder: 1,
    description: '30 days a year, earned at 2.5 days per completed month. Not paid during probation; shortfall becomes loss of pay (LOP).' },
  { code: 'SL', name: 'Sick Leave', color: '#c0573e', annualDays: 90, countMode: 'WORKING', requiresDocument: true, sortOrder: 2,
    description: 'Up to 90 days a year: first 15 full pay, next 30 half pay, last 45 unpaid. Unpaid during probation. Medical certificate required.' },
  { code: 'ML', name: 'Maternity Leave', color: '#b0628f', annualDays: 60, countMode: 'CALENDAR', gender: 'FEMALE', allowDuringProbation: true, sortOrder: 3,
    description: '60 days: 45 full pay, 15 half pay. Can start up to 30 days before the expected delivery date.' },
  { code: 'PL', name: 'Parental Leave', color: '#5b7fb0', annualDays: 5, countMode: 'WORKING', allowDuringProbation: true, sortOrder: 4,
    description: '5 working days, to be taken within 6 months of the child\'s birth.' },
  { code: 'BL', name: 'Bereavement Leave', color: '#6b6b6b', annualDays: 5, countMode: 'CALENDAR', allowDuringProbation: true, sortOrder: 5,
    description: '5 days for a spouse; 3 days for a parent, child, sibling, grandchild or grandparent. HR adjusts the split if needed.' },
  { code: 'STL', name: 'Study Leave', color: '#8a6d3b', annualDays: 10, countMode: 'WORKING', minServiceMonths: 24, sortOrder: 6,
    description: '10 working days a year to sit exams at an accredited UAE institution, after 2 years of service.' },
  { code: 'HJ', name: 'Hajj Leave', color: '#2f6f73', annualDays: 30, countMode: 'CALENDAR', paid: false, oncePerEmployment: true, allowDuringProbation: true, sortOrder: 7,
    description: 'Up to 30 days unpaid, once during employment.' },
  { code: 'CL', name: 'Compassionate Leave', color: '#9a7b4f', annualDays: null, countMode: 'WORKING', allowDuringProbation: true, sortOrder: 8,
    description: 'Company discretion. No yearly cap set yet; HR to confirm.' },
  { code: 'UL', name: 'Unpaid Leave', color: '#7d7d7d', annualDays: null, countMode: 'WORKING', paid: false, allowDuringProbation: true, sortOrder: 9,
    description: 'Unpaid leave agreed with the company. Counted as loss of pay.' },
];

// Cabinet Resolution No. 27 of 2024. Islamic holidays are expected dates until
// confirmed by moon sighting, so they are marked tentative.
const HOLIDAYS: Array<[string, string, boolean]> = [
  ['2026-12-02', 'Eid Al Etihad (National Day)', false],
  ['2026-12-03', 'Eid Al Etihad (National Day)', false],
  ['2027-01-01', "New Year's Day", false],
  ['2027-03-09', 'Eid Al Fitr', true],
  ['2027-03-10', 'Eid Al Fitr', true],
  ['2027-03-11', 'Eid Al Fitr', true],
  ['2027-05-15', 'Arafah Day', true],
  ['2027-05-16', 'Eid Al Adha', true],
  ['2027-05-17', 'Eid Al Adha', true],
  ['2027-05-18', 'Eid Al Adha', true],
  ['2027-06-06', 'Hijri New Year', true],
  ['2027-08-14', "Prophet Muhammad's Birthday", true],
  ['2027-12-02', 'Eid Al Etihad (National Day)', false],
  ['2027-12-03', 'Eid Al Etihad (National Day)', false],
];

async function base() {
  for (const t of LEAVE_TYPES) {
    await prisma.leaveType.upsert({ where: { code: t.code }, create: t, update: {} });
  }
  for (const [date, name, tentative] of HOLIDAYS) {
    await prisma.holiday.upsert({ where: { date: d(date) }, create: { date: d(date), name, tentative }, update: {} });
  }
  const adminEmail = process.env.ADMIN_EMAIL?.toLowerCase();
  if (adminEmail) {
    const exists = await prisma.employee.findUnique({ where: { email: adminEmail } });
    if (!exists) {
      await prisma.employee.create({
        data: {
          code: process.env.ADMIN_CODE ?? 'ADMIN', name: process.env.ADMIN_NAME ?? 'Leave Hub Admin', email: adminEmail,
          joinDate: d('2020-01-01'), roles: ['EMPLOYEE', 'ADMIN', 'HR_MANAGER'],
        },
      });
      console.log(`Created admin ${adminEmail}`);
    }
  }
}

async function demo() {
  if (await prisma.employee.findUnique({ where: { code: '10001' } })) {
    console.log('Demo employees already present.');
    return;
  }
  const mk = (data: Prisma.EmployeeUncheckedCreateInput) => prisma.employee.create({ data: { alOpeningYear: 2026, ...data } });
  const gm = await mk({ code: '10001', name: 'Rashid Al Mansoori', email: 'gm@demo.evertech.local', department: 'Management', designation: 'General Manager', gender: 'MALE', joinDate: d('2015-03-01'), roles: ['EMPLOYEE', 'GM'] });
  const hrm = await mk({ code: '10002', name: 'Priya Nair', email: 'hrm@demo.evertech.local', department: 'HR & Admin', designation: 'HR Manager', gender: 'FEMALE', joinDate: d('2018-06-10'), roles: ['EMPLOYEE', 'HR_MANAGER', 'ADMIN'], hodId: gm.id, alOpeningBalance: 4 });
  const hr = await mk({ code: '10003', name: 'Fatima Hassan', email: 'hr@demo.evertech.local', department: 'HR & Admin', designation: 'HR Executive', gender: 'FEMALE', joinDate: d('2021-02-01'), roles: ['EMPLOYEE', 'HR'], hodId: hrm.id });
  const hodIt = await mk({ code: '10004', name: 'Anil Kumar', email: 'it.hod@demo.evertech.local', department: 'IT Infrastructure', designation: 'Head of IT Infrastructure', gender: 'MALE', joinDate: d('2017-09-15'), roles: ['EMPLOYEE', 'HOD'], hodId: gm.id, alOpeningBalance: 6 });
  const hodSales = await mk({ code: '10005', name: 'Omar Siddiqui', email: 'sales.hod@demo.evertech.local', department: 'Sales', designation: 'Sales Manager', gender: 'MALE', joinDate: d('2019-01-07'), roles: ['EMPLOYEE', 'HOD'], hodId: gm.id });
  const staff = [
    { code: '10006', name: 'Jibin Thomas', dept: 'IT Infrastructure', des: 'Network Engineer', g: 'MALE', join: '2022-04-03', hod: hodIt.id, open: 3 },
    { code: '10007', name: 'Sneha Menon', dept: 'IT Infrastructure', des: 'Systems Engineer', g: 'FEMALE', join: '2023-08-20', hod: hodIt.id, open: 0 },
    { code: '10008', name: 'Mohammed Irfan', dept: 'IT Infrastructure', des: 'Field Technician', g: 'MALE', join: '2026-09-01', hod: hodIt.id, open: 0 },
    { code: '10009', name: 'Ayesha Khan', dept: 'Sales', des: 'Account Manager', g: 'FEMALE', join: '2020-11-15', hod: hodSales.id, open: 8 },
    { code: '10010', name: 'Rahul Varghese', dept: 'Sales', des: 'Pre-sales Engineer', g: 'MALE', join: '2024-02-12', hod: hodSales.id, open: 1.5 },
  ] as const;
  const created: Record<string, number> = {};
  for (const s of staff) {
    const e = await mk({ code: s.code, name: s.name, email: `${s.code}@demo.evertech.local`, department: s.dept, designation: s.des, gender: s.g, joinDate: d(s.join), roles: ['EMPLOYEE'], hodId: s.hod, alOpeningBalance: s.open });
    created[s.code] = e.id;
  }
  const al = await prisma.leaveType.findUniqueOrThrow({ where: { code: 'AL' } });
  const sl = await prisma.leaveType.findUniqueOrThrow({ where: { code: 'SL' } });
  // A few finished requests so the screens have something to show.
  const reqs: Prisma.LeaveRequestUncheckedCreateInput[] = [
    { number: 'LR-2026-0001', employeeId: created['10006'], leaveTypeId: al.id, startDate: d('2026-08-10'), endDate: d('2026-08-21'), days: 10, fullPayDays: 10, status: 'APPROVED', createdById: created['10006'], reason: 'Family visit to Kerala' },
    { number: 'LR-2026-0002', employeeId: created['10009'], leaveTypeId: sl.id, startDate: d('2026-10-05'), endDate: d('2026-10-06'), days: 2, fullPayDays: 2, status: 'APPROVED', createdById: created['10009'], reason: 'Fever' },
    { number: 'LR-2026-0003', employeeId: created['10010'], leaveTypeId: al.id, startDate: d('2026-11-16'), endDate: d('2026-11-18'), days: 3, fullPayDays: 3, status: 'REJECTED', createdById: created['10010'], reason: 'Personal', },
    { number: 'LR-2026-0004', employeeId: hr.id, leaveTypeId: al.id, startDate: d('2026-12-28'), endDate: d('2026-12-31'), days: 4, fullPayDays: 4, status: 'APPROVED', createdById: hr.id, reason: 'Year-end break' },
  ];
  for (const r of reqs) {
    const decision = r.status === 'APPROVED' ? 'APPROVED' : 'REJECTED';
    await prisma.leaveRequest.create({
      data: {
        ...r,
        approvals: { create: [{ decision: 'SUBMITTED', actorId: r.createdById }, { decision, stage: 'HR', actorId: hr.id === r.employeeId ? hrm.id : hr.id, comment: decision === 'REJECTED' ? 'Project go-live that week' : null }] },
      },
    });
  }
  console.log('Demo employees and requests added.');
}

base()
  .then(() => (process.argv.includes('--demo') ? demo() : undefined))
  .then(() => console.log('Seed complete.'))
  .finally(() => prisma.$disconnect());
