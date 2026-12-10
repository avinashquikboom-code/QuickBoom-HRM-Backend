/**
 * Regression: one unpaid day costs one 30th of salary in every month length,
 * full attendance pays exactly the monthly salary, and overtime reaches net.
 */
import { classifyPayrollAttendance } from '../src/utils/attendanceSummary';
import { fixedThirtyDaySalary } from '../src/utils/fixedThirtyDaySalary';
import { computePayrollSettlement, reconcileOfficialPayslipDisplay } from '../src/utils/salaryGross';

let failures = 0;
function check(desc: string, cond: boolean, detail?: unknown) {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${desc}${cond ? '' : `  got ${JSON.stringify(detail)}`}`);
  if (!cond) failures++;
}

const WORKING = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const pad = (n: number) => String(n).padStart(2, '0');

function basisFor(year: number, month: number, salary: number, opts: { absent?: number[]; leaveStatus?: number[]; joining?: string; today?: string } = {}) {
  const days = new Date(year, month, 0).getDate();
  const records: any[] = [];
  for (let d = 1; d <= days; d++) {
    const ymd = `${year}-${pad(month)}-${pad(d)}`;
    if (opts.today && ymd > opts.today) continue;
    if (opts.joining && ymd < opts.joining) continue;
    const name = new Date(year, month - 1, d, 12).toLocaleDateString('en-US', { weekday: 'long' });
    if (!WORKING.includes(name) || opts.absent?.includes(d)) continue;
    records.push({ date: ymd, status: opts.leaveStatus?.includes(d) ? 'LEAVE' : 'PRESENT' });
  }
  const c = classifyPayrollAttendance({
    year, month, workingDayNames: WORKING, holidayYmds: [], records, leaves: [],
    todayYmd: opts.today || '2099-12-31', joiningYmd: opts.joining,
  });
  return fixedThirtyDaySalary(salary, c, [], { enabled: false });
}

// Full attendance pays exactly the monthly salary in every month length.
for (const [y, m, label] of [[2026, 11, '30-day'], [2026, 12, '31-day'], [2027, 2, '28-day'], [2028, 2, '29-day']] as const) {
  const b = basisFor(y, m, 25000);
  check(`${label} month, full attendance: payable 30`, b.standardPayableDays === 30, b.standardPayableDays);
  check(`${label} month, full attendance: base 25000.00`, b.baseSalary === 25000, b.baseSalary);
}

// One absence costs exactly one day (25000 / 30 = 833.33) whatever the month length.
for (const [y, m, label] of [[2026, 11, '30-day'], [2026, 12, '31-day'], [2027, 2, '28-day']] as const) {
  const b = basisFor(y, m, 25000, { absent: [3] });
  check(`${label} month, 1 absence: payable 29`, b.standardPayableDays === 29, b.standardPayableDays);
  check(`${label} month, 1 absence: base 24166.67`, b.baseSalary === 24166.67, b.baseSalary);
  check(`${label} month, 1 absence: base + deduction = salary`, Math.abs(b.baseSalary + b.unpaidDeduction - 25000) < 0.001);
}

// Mid-month joiner is prorated on calendar days: joined 16 Dec (16 of 31 days).
{
  const b = basisFor(2026, 12, 31000, { joining: '2026-12-16' });
  check('joined 16 Dec, full attendance after joining: payable 15.48', b.standardPayableDays === 15.48, b.standardPayableDays);
}

// Days not reached yet in an open month are not paid yet.
{
  const b = basisFor(2026, 12, 25000, { today: '2026-12-10' });
  check('open month on 10 Dec: payable below 30', b.standardPayableDays < 30, b.standardPayableDays);
}

// Overtime is part of earnings and net.
{
  const s = computePayrollSettlement({ baseGrossEarnings: 20000, overtime: 1500, totalDeductions: 1000 });
  check('overtime included in total earnings', s.totalEarnings === 21500, s.totalEarnings);
  check('overtime included in net', s.netSalary === 20500, s.netSalary);
  const r = reconcileOfficialPayslipDisplay({ basicSalary: 20000, overtimeAmount: 1500, totalDeductions: 1000 });
  check('official display lists overtime and still reconciles', r.componentSumMatchesGross && r.netSalary === 20500, r);
}

if (failures) {
  console.error(`\n${failures} salary month-length check(s) failed`);
  process.exit(1);
}
console.log('\nsalary month-length regression: all passed');
