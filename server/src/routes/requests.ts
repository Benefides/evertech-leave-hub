import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import type { Employee, Prisma, Stage } from '@prisma/client';
import { prisma } from '../db.js';
import { env } from '../env.js';
import { getSettings } from '../settings.js';
import { parseISODate, toISODate, todayUTC } from '../dates.js';
import { evaluateRequest } from '../rules.js';
import {
  approversFor, canAct, canView, hasRole, HR_ROLES, nextStage, STAGE_LABEL, visibleWhere, waitingForWhere,
} from '../workflow.js';
import { sendMail } from '../notify.js';

export const requestsRouter = Router();

const num = (v: Prisma.Decimal | number | null) => (v == null ? 0 : Number(v));
const HttpError = (status: number, message: string) => Object.assign(new Error(message), { status });

const includeFull = {
  employee: { include: { hod: { select: { id: true, name: true } } } },
  leaveType: true,
  createdBy: { select: { id: true, name: true } },
  approvals: { include: { actor: { select: { id: true, name: true } } }, orderBy: { createdAt: 'asc' as const } },
  attachments: true,
} satisfies Prisma.LeaveRequestInclude;

type FullRequest = Prisma.LeaveRequestGetPayload<{ include: typeof includeFull }>;

async function toDTO(r: FullRequest, user: Employee, withApprovers = false) {
  const actable = canAct(user, r, r.employee);
  const isHr = hasRole(user, ...HR_ROLES);
  const isOwner = r.employeeId === user.id;
  const futureStart = r.startDate > todayUTC();
  return {
    id: r.id,
    number: r.number,
    employee: {
      id: r.employee.id, name: r.employee.name, code: r.employee.code,
      department: r.employee.department, designation: r.employee.designation, hod: r.employee.hod?.name ?? null,
    },
    leaveType: { id: r.leaveType.id, code: r.leaveType.code, name: r.leaveType.name, color: r.leaveType.color },
    startDate: toISODate(r.startDate),
    endDate: toISODate(r.endDate),
    halfDay: r.halfDay,
    days: num(r.days),
    fullPayDays: num(r.fullPayDays),
    halfPayDays: num(r.halfPayDays),
    unpaidDays: num(r.unpaidDays),
    reason: r.reason,
    contactWhileAway: r.contactWhileAway,
    handoverTo: r.handoverTo,
    status: r.status,
    currentStage: r.currentStage,
    currentStageLabel: r.currentStage ? STAGE_LABEL[r.currentStage] : null,
    warnings: r.warnings,
    createdBy: r.createdBy.id === r.employeeId ? null : r.createdBy.name,
    createdAt: r.createdAt.toISOString(),
    history: r.approvals.map((a) => ({
      stage: a.stage, stageLabel: a.stage ? STAGE_LABEL[a.stage] : null, decision: a.decision,
      actor: a.actor?.name ?? null, comment: a.comment, at: a.createdAt.toISOString(),
    })),
    attachments: r.attachments.map((a) => ({ id: a.id, fileName: a.fileName, size: a.size })),
    can: {
      act: actable,
      editSplit: r.status === 'PENDING' && isHr && !isOwner,
      cancel:
        (r.status === 'PENDING' && (isOwner || isHr || r.createdById === user.id)) ||
        (r.status === 'APPROVED' && (isHr ? !isOwner : isOwner && futureStart)),
      attach: r.status !== 'CANCELLED' && (isOwner || isHr || r.createdById === user.id),
    },
    currentApprovers:
      withApprovers && r.currentStage
        ? (await approversFor(r.currentStage, r.employee)).map((e) => e.name)
        : undefined,
  };
}

// ---------- filters ----------

const listQuery = z.object({
  scope: z.enum(['mine', 'team', 'all']).optional(),
  q: z.string().optional(),
  leaveTypeId: z.coerce.number().int().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED']).optional(),
  waiting: z.enum(['1', 'true']).optional(),
  employeeId: z.coerce.number().int().optional(),
});

function buildWhere(user: Employee, raw: unknown, includeStatus = true): Prisma.LeaveRequestWhereInput {
  const q = listQuery.parse(raw);
  const and: Prisma.LeaveRequestWhereInput[] = [visibleWhere(user)];
  if (q.scope === 'mine') and.push({ employeeId: user.id });
  if (q.scope === 'team') and.push({ employee: { hodId: user.id } });
  if (q.waiting) and.push(waitingForWhere(user));
  if (q.employeeId) and.push({ employeeId: q.employeeId });
  if (q.leaveTypeId) and.push({ leaveTypeId: q.leaveTypeId });
  if (q.from) and.push({ endDate: { gte: parseISODate(q.from) } });
  if (q.to) and.push({ startDate: { lte: parseISODate(q.to) } });
  if (includeStatus && q.status) and.push({ status: q.status });
  if (q.q?.trim()) {
    const t = q.q.trim();
    and.push({
      OR: [
        { number: { contains: t, mode: 'insensitive' } },
        { employee: { name: { contains: t, mode: 'insensitive' } } },
        { employee: { code: { contains: t, mode: 'insensitive' } } },
      ],
    });
  }
  return { AND: and };
}

requestsRouter.get('/api/requests', async (req, res) => {
  const user = req.user!;
  const rows = await prisma.leaveRequest.findMany({
    where: buildWhere(user, req.query),
    include: includeFull,
    orderBy: [{ startDate: 'desc' }, { id: 'desc' }],
    take: 1000,
  });
  res.json(await Promise.all(rows.map((r) => toDTO(r, user))));
});

requestsRouter.get('/api/requests/stats', async (req, res) => {
  const user = req.user!;
  const where = buildWhere(user, req.query, false);
  const groups = await prisma.leaveRequest.groupBy({ by: ['status'], where, _count: { _all: true } });
  const by = Object.fromEntries(groups.map((g) => [g.status, g._count._all]));
  const waitingForMe = await prisma.leaveRequest.count({ where: waitingForWhere(user) });
  const today = todayUTC();
  const onLeaveToday = await prisma.leaveRequest.count({
    where: { AND: [visibleWhere(user), { status: 'APPROVED', startDate: { lte: today }, endDate: { gte: today } }] },
  });
  res.json({
    total: groups.reduce((a, g) => a + g._count._all, 0),
    pending: by.PENDING ?? 0,
    approved: by.APPROVED ?? 0,
    rejected: by.REJECTED ?? 0,
    cancelled: by.CANCELLED ?? 0,
    waitingForMe,
    onLeaveToday,
  });
});

requestsRouter.get('/api/requests/export.csv', async (req, res) => {
  const user = req.user!;
  const rows = await prisma.leaveRequest.findMany({
    where: buildWhere(user, req.query),
    include: includeFull,
    orderBy: [{ startDate: 'asc' }, { id: 'asc' }],
  });
  const header = [
    'Request No', 'Employee Code', 'Employee', 'Department', 'Leave Type', 'From', 'To', 'Half Day', 'Days',
    'Full Pay Days', 'Half Pay Days', 'Unpaid (LOP) Days', 'Status', 'Waiting On', 'Reason', 'Applied On', 'Last Action By',
  ];
  const esc = (v: unknown) => {
    let s = v == null ? '' : String(v);
    if (/^[=+\-@]/.test(s)) s = `'${s}`; // keep spreadsheet formulas from running
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [header.join(',')];
  for (const r of rows) {
    const last = [...r.approvals].reverse().find((a) => a.actor);
    lines.push([
      r.number, r.employee.code, r.employee.name, r.employee.department, r.leaveType.name,
      toISODate(r.startDate), toISODate(r.endDate), r.halfDay === 'NONE' ? '' : r.halfDay.replace('_', ' ').toLowerCase(),
      num(r.days), num(r.fullPayDays), num(r.halfPayDays), num(r.unpaidDays), r.status,
      r.currentStage ? STAGE_LABEL[r.currentStage] : '', r.reason, toISODate(r.createdAt), last?.actor?.name ?? '',
    ].map(esc).join(','));
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="leave-requests-${toISODate(todayUTC())}.csv"`);
  res.send('\uFEFF' + lines.join('\r\n'));
});

// ---------- apply ----------

const applyBody = z.object({
  employeeId: z.number().int().optional(),
  leaveTypeId: z.number().int(),
  startDate: z.string(),
  endDate: z.string(),
  halfDay: z.enum(['NONE', 'FIRST_HALF', 'SECOND_HALF']).default('NONE'),
  hasDocument: z.boolean().optional(),
  reason: z.string().max(1000).optional(),
  contactWhileAway: z.string().max(200).optional(),
  handoverTo: z.string().max(200).optional(),
});

async function resolveApplicant(user: Employee, employeeId?: number) {
  if (!employeeId || employeeId === user.id) {
    if (user.isSystem) throw HttpError(400, 'The admin account cannot apply for leave. Choose an employee.');
    return user;
  }
  if (!hasRole(user, 'HR', 'HR_MANAGER', 'ADMIN')) throw HttpError(403, 'Only HR can apply for someone else.');
  const emp = await prisma.employee.findFirst({ where: { id: employeeId, active: true, isSystem: false } });
  if (!emp) throw HttpError(404, 'Employee not found');
  return emp;
}

requestsRouter.post('/api/requests/preview', async (req, res) => {
  const body = applyBody.parse(req.body);
  const emp = await resolveApplicant(req.user!, body.employeeId);
  const type = await prisma.leaveType.findFirst({ where: { id: body.leaveTypeId, active: true } });
  if (!type) throw HttpError(404, 'Leave type not found');
  const s = await getSettings();
  const ev = await evaluateRequest({
    employee: emp, leaveType: type, startDate: parseISODate(body.startDate), endDate: parseISODate(body.endDate),
    halfDay: body.halfDay, hasDocument: Boolean(body.hasDocument),
  }, s);
  const first = await nextStage(null, emp, s);
  res.json({ ...ev, firstStage: first.stage ? STAGE_LABEL[first.stage] : null });
});

async function nextNumber(tx: Prisma.TransactionClient, year: number) {
  const prefix = `LR-${year}-`;
  const last = await tx.leaveRequest.findFirst({
    where: { number: { startsWith: prefix } }, orderBy: { number: 'desc' }, select: { number: true },
  });
  const seq = last ? Number(last.number.slice(prefix.length)) + 1 : 1;
  return `${prefix}${String(seq).padStart(4, '0')}`;
}

requestsRouter.post('/api/requests', async (req, res) => {
  const user = req.user!;
  const body = applyBody.parse(req.body);
  const emp = await resolveApplicant(user, body.employeeId);
  const type = await prisma.leaveType.findFirst({ where: { id: body.leaveTypeId, active: true } });
  if (!type) throw HttpError(404, 'Leave type not found');
  const s = await getSettings();
  const startDate = parseISODate(body.startDate);
  const endDate = parseISODate(body.endDate);
  const ev = await evaluateRequest({
    employee: emp, leaveType: type, startDate, endDate, halfDay: body.halfDay, hasDocument: Boolean(body.hasDocument),
  }, s);
  if (ev.errors.length) return res.status(400).json({ error: ev.errors.join(' '), errors: ev.errors });

  const { stage, skipped } = await nextStage(null, emp, s);
  const created = await prisma.$transaction(async (tx) => {
    const number = await nextNumber(tx, startDate.getUTCFullYear());
    return tx.leaveRequest.create({
      data: {
        number, employeeId: emp.id, leaveTypeId: type.id, startDate, endDate, halfDay: body.halfDay,
        days: ev.days, fullPayDays: ev.fullPayDays, halfPayDays: ev.halfPayDays, unpaidDays: ev.unpaidDays,
        reason: body.reason, contactWhileAway: body.contactWhileAway, handoverTo: body.handoverTo,
        warnings: ev.warnings.filter((w) => !w.includes('supporting document') || !body.hasDocument),
        status: stage ? 'PENDING' : 'APPROVED',
        currentStage: stage,
        createdById: user.id,
        approvals: {
          create: [
            { decision: 'SUBMITTED', actorId: user.id, comment: emp.id !== user.id ? `Applied by ${user.name} for ${emp.name}` : null },
            ...skipped.map((st) => ({ stage: st, decision: 'SKIPPED' as const, comment: 'No approver available' })),
          ],
        },
      },
      include: includeFull,
    });
  });

  await notifyAfterChange(created, 'submitted');
  res.status(201).json(await toDTO(created, user, true));
});

// ---------- one request ----------

async function loadVisible(user: Employee, id: number) {
  const r = await prisma.leaveRequest.findUnique({ where: { id }, include: includeFull });
  if (!r || !canView(user, r.employee)) throw HttpError(404, 'Request not found');
  return r;
}

requestsRouter.get('/api/requests/:id', async (req, res) => {
  const user = req.user!;
  const r = await loadVisible(user, Number(req.params.id));
  const s = await getSettings();
  // Fresh balance check for approvers (like the "To be filled by HR" box on the paper form)
  const ev = await evaluateRequest({
    employee: r.employee, leaveType: r.leaveType, startDate: r.startDate, endDate: r.endDate,
    halfDay: r.halfDay, hasDocument: r.attachments.length > 0, excludeRequestId: r.id,
  }, s);
  res.json({
    ...(await toDTO(r, user, true)),
    check: {
      balance: ev.balance,
      suggested: { fullPayDays: ev.fullPayDays, halfPayDays: ev.halfPayDays, unpaidDays: ev.unpaidDays },
      warnings: ev.warnings,
      probationEnds: ev.probationEnds,
    },
  });
});

const splitBody = z.object({
  fullPayDays: z.number().min(0),
  halfPayDays: z.number().min(0),
  unpaidDays: z.number().min(0),
});

async function applySplit(tx: Prisma.TransactionClient, r: FullRequest, user: Employee, split: z.infer<typeof splitBody>) {
  const total = Math.round((split.fullPayDays + split.halfPayDays + split.unpaidDays) * 100) / 100;
  if (total !== num(r.days)) throw HttpError(400, `Split must add up to ${num(r.days)} days (got ${total}).`);
  const changed =
    split.fullPayDays !== num(r.fullPayDays) || split.halfPayDays !== num(r.halfPayDays) || split.unpaidDays !== num(r.unpaidDays);
  if (!changed) return;
  await tx.leaveRequest.update({ where: { id: r.id }, data: split });
  await tx.approval.create({
    data: {
      requestId: r.id, stage: r.currentStage, actorId: user.id, decision: 'EDITED',
      comment: `Split set to ${split.fullPayDays} full pay / ${split.halfPayDays} half pay / ${split.unpaidDays} unpaid`,
    },
  });
}

requestsRouter.patch('/api/requests/:id/split', async (req, res) => {
  const user = req.user!;
  const r = await loadVisible(user, Number(req.params.id));
  const dto = await toDTO(r, user);
  if (!dto.can.editSplit) throw HttpError(403, 'You cannot change this request.');
  const split = splitBody.parse(req.body);
  await prisma.$transaction((tx) => applySplit(tx, r, user, split));
  res.json(await toDTO(await loadVisible(user, r.id), user, true));
});

const decisionBody = z.object({ comment: z.string().max(1000).optional(), split: splitBody.optional() });

requestsRouter.post('/api/requests/:id/approve', async (req, res) => {
  const user = req.user!;
  const body = decisionBody.parse(req.body ?? {});
  const r = await loadVisible(user, Number(req.params.id));
  if (!canAct(user, r, r.employee)) throw HttpError(403, 'This request is not waiting for you.');
  const s = await getSettings();
  const from = r.currentStage as Stage;
  const history = await prisma.approval.findMany({ where: { requestId: r.id, stage: { not: null } }, select: { stage: true } });
  const done = history.map((h) => h.stage as Stage);
  const { stage, skipped } = await nextStage(from, r.employee, s, done);

  await prisma.$transaction(async (tx) => {
    // Guard against two approvers acting at the same moment
    const fresh = await tx.leaveRequest.updateMany({
      where: { id: r.id, status: 'PENDING', currentStage: from },
      data: { currentStage: stage, status: stage ? 'PENDING' : 'APPROVED' },
    });
    if (fresh.count !== 1) throw HttpError(409, 'Someone else has already acted on this request.');
    if (body.split && hasRole(user, ...HR_ROLES)) await applySplit(tx, r, user, body.split);
    await tx.approval.create({ data: { requestId: r.id, stage: from, actorId: user.id, decision: 'APPROVED', comment: body.comment } });
    for (const st of skipped) {
      await tx.approval.create({ data: { requestId: r.id, stage: st, decision: 'SKIPPED', comment: 'No approver available' } });
    }
  });
  const updated = await loadVisible(user, r.id);
  await notifyAfterChange(updated, stage ? 'advanced' : 'approved', user, body.comment);
  res.json(await toDTO(updated, user, true));
});

requestsRouter.post('/api/requests/:id/reject', async (req, res) => {
  const user = req.user!;
  const body = decisionBody.parse(req.body ?? {});
  if (!body.comment?.trim()) throw HttpError(400, 'Please give a reason for rejecting.');
  const r = await loadVisible(user, Number(req.params.id));
  if (!canAct(user, r, r.employee)) throw HttpError(403, 'This request is not waiting for you.');
  const from = r.currentStage as Stage;
  await prisma.$transaction(async (tx) => {
    const fresh = await tx.leaveRequest.updateMany({
      where: { id: r.id, status: 'PENDING', currentStage: from },
      data: { status: 'REJECTED', currentStage: null },
    });
    if (fresh.count !== 1) throw HttpError(409, 'Someone else has already acted on this request.');
    await tx.approval.create({ data: { requestId: r.id, stage: from, actorId: user.id, decision: 'REJECTED', comment: body.comment } });
  });
  const updated = await loadVisible(user, r.id);
  await notifyAfterChange(updated, 'rejected', user, body.comment);
  res.json(await toDTO(updated, user, true));
});

requestsRouter.post('/api/requests/:id/cancel', async (req, res) => {
  const user = req.user!;
  const body = decisionBody.parse(req.body ?? {});
  const r = await loadVisible(user, Number(req.params.id));
  const dto = await toDTO(r, user);
  if (!dto.can.cancel) throw HttpError(403, 'You cannot cancel this request.');
  const wasApproved = r.status === 'APPROVED';
  await prisma.$transaction(async (tx) => {
    const fresh = await tx.leaveRequest.updateMany({
      where: { id: r.id, status: r.status }, data: { status: 'CANCELLED', currentStage: null },
    });
    if (fresh.count !== 1) throw HttpError(409, 'This request has just changed. Reload and try again.');
    await tx.approval.create({ data: { requestId: r.id, stage: r.currentStage, actorId: user.id, decision: 'CANCELLED', comment: body.comment } });
  });
  const updated = await loadVisible(user, r.id);
  await notifyAfterChange(updated, wasApproved ? 'cancelledApproved' : 'cancelled', user, body.comment, r.currentStage);
  res.json(await toDTO(updated, user, true));
});

// ---------- attachments ----------

fs.mkdirSync(env.uploadDir, { recursive: true });
const upload = multer({
  storage: multer.diskStorage({
    destination: env.uploadDir,
    filename: (_req, file, cb) => cb(null, `${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase().slice(0, 10)}`),
  }),
  limits: { fileSize: env.maxUploadMb * 1024 * 1024, files: 5 },
  fileFilter: (_req, file, cb) => {
    const ok = /^(application\/pdf|image\/(png|jpe?g|heic|webp)|application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document|application\/msword)$/.test(file.mimetype);
    if (ok) cb(null, true); else cb(HttpError(400, 'Only PDF, Word or image files can be attached.'));
  },
});

requestsRouter.post('/api/requests/:id/attachments', upload.array('files', 5), async (req, res) => {
  const user = req.user!;
  const files = (req.files as Express.Multer.File[]) ?? [];
  try {
    const r = await loadVisible(user, Number(req.params.id));
    const dto = await toDTO(r, user);
    if (!dto.can.attach) throw HttpError(403, 'You cannot add files to this request.');
    for (const f of files) {
      await prisma.attachment.create({
        data: { requestId: r.id, fileName: f.originalname.slice(0, 200), storedName: f.filename, mimeType: f.mimetype, size: f.size },
      });
    }
    if (files.length) {
      // Clear the "missing document" warning once something is attached.
      await prisma.leaveRequest.update({
        where: { id: r.id }, data: { warnings: r.warnings.filter((w) => !w.includes('supporting document')) },
      });
    }
    res.json(await toDTO(await loadVisible(user, r.id), user, true));
  } catch (e) {
    for (const f of files) fs.rm(f.path, () => {});
    throw e;
  }
});

requestsRouter.get('/api/attachments/:id', async (req, res) => {
  const user = req.user!;
  const a = await prisma.attachment.findUnique({ where: { id: Number(req.params.id) }, include: { request: { include: { employee: true } } } });
  if (!a || !canView(user, a.request.employee)) throw HttpError(404, 'File not found');
  res.setHeader('Content-Type', a.mimeType);
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(a.fileName)}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(path.resolve(env.uploadDir, a.storedName));
});

// ---------- notifications ----------

type Event = 'submitted' | 'advanced' | 'approved' | 'rejected' | 'cancelled' | 'cancelledApproved';

async function notifyAfterChange(r: FullRequest, ev: Event, actor?: Employee, comment?: string, prevStage?: Stage | null) {
  const link = `${env.appUrl}/leave?request=${r.id}`;
  const what = `${r.leaveType.name}, ${toISODate(r.startDate)} to ${toISODate(r.endDate)} (${num(r.days)} day${num(r.days) === 1 ? '' : 's'})`;
  const approverEmails = async (st: Stage | null | undefined) =>
    st ? (await approversFor(st, r.employee)).map((e) => e.email) : [];

  if (ev === 'submitted' || ev === 'advanced') {
    if (r.currentStage) {
      await sendMail(await approverEmails(r.currentStage), `Leave approval needed: ${r.employee.name} (${r.number})`, [
        `${r.employee.name} (${r.employee.code}) has applied for ${what}.`,
        `It is waiting for your approval as ${STAGE_LABEL[r.currentStage]}.`,
        ...(r.reason ? [`Reason: ${r.reason}`] : []),
        link,
      ]);
    }
    if (ev === 'submitted') {
      await sendMail([r.employee.email], `Leave request ${r.number} submitted`, [
        `Your request for ${what} has been submitted.`,
        r.currentStage ? `Next: ${STAGE_LABEL[r.currentStage]} approval.` : 'It was approved automatically.',
        link,
      ]);
    }
  }
  if (ev === 'approved') {
    await sendMail([r.employee.email], `Leave approved: ${r.number}`, [
      `Your request for ${what} has been approved${actor ? ` by ${actor.name}` : ''}.`,
      ...(num(r.unpaidDays) > 0 ? [`${num(r.unpaidDays)} day(s) are unpaid (LOP).`] : []),
      ...(comment ? [`Comment: ${comment}`] : []),
      link,
    ]);
  }
  if (ev === 'rejected') {
    await sendMail([r.employee.email], `Leave not approved: ${r.number}`, [
      `Your request for ${what} was not approved by ${actor?.name}.`,
      `Reason: ${comment}`,
      link,
    ]);
  }
  if (ev === 'cancelled' || ev === 'cancelledApproved') {
    const hr = ev === 'cancelledApproved'
      ? (await prisma.employee.findMany({ where: { active: true, roles: { hasSome: ['HR', 'HR_MANAGER'] } } })).map((e) => e.email)
      : await approverEmails(prevStage);
    const to = [...hr, r.employee.email].filter((e) => e !== actor?.email);
    await sendMail(to, `Leave cancelled: ${r.number}`, [
      `${r.employee.name}'s request for ${what} was cancelled by ${actor?.name}.`,
      ...(comment ? [`Comment: ${comment}`] : []),
      link,
    ]);
  }
}
