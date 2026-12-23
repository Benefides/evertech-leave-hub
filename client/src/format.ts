const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const parse = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`);

export function fmtDate(iso: string, withDay = false) {
  const d = parse(iso);
  const s = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  return withDay ? `${DAYS[d.getUTCDay()]}, ${s}` : s;
}

export function fmtRange(a: string, b: string) {
  if (a === b) return fmtDate(a);
  const da = parse(a), db = parse(b);
  if (da.getUTCFullYear() === db.getUTCFullYear()) {
    return `${da.getUTCDate()} ${MONTHS[da.getUTCMonth()]} – ${fmtDate(b)}`;
  }
  return `${fmtDate(a)} – ${fmtDate(b)}`;
}

export function fmtDateTime(iso: string) {
  const d = new Date(iso);
  return d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export const fmtDays = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1).replace(/\.0$/, '')} day${n === 1 ? '' : 's'}`;
export const fmtNum = (n: number | null | undefined) => (n == null ? '—' : Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, ''));

export function todayISO() {
  const now = new Date(Date.now() + 4 * 3_600_000); // UAE time
  return now.toISOString().slice(0, 10);
}

export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const DAY_NAMES = DAYS;

export const ROLE_LABEL: Record<string, string> = {
  EMPLOYEE: 'Employee', HOD: 'Head of Dept', HR: 'HR', HR_MANAGER: 'HR Manager', GM: 'General Manager', ADMIN: 'Admin',
};

export const STATUS_LABEL: Record<string, string> = {
  PENDING: 'Pending', APPROVED: 'Approved', REJECTED: 'Rejected', CANCELLED: 'Cancelled',
};
