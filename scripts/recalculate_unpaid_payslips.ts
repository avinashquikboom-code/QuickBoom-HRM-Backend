/**
 * Recalculate stored payslips that were saved with wrong amounts.
 *
 * Before the fix, the nightly cron generated the current month's payslips with
 * status "Approved". Approved counts as final, so those slips were never
 * recalculated and kept partial-month attendance. Overtime was also left out of
 * net pay, and 28/31-day months deducted absences wrongly.
 *
 * DRY RUN BY DEFAULT: prints old vs new net pay and changes nothing.
 *
 *   npx ts-node --transpile-only scripts/recalculate_unpaid_payslips.ts --from=2026-10 --to=2026-11
 *   ... --include-approved   also recalculate APPROVED (not paid) slips; they go back to "Pending Approval"
 *   ... --include-current-month  also reset the open month's auto-approved slips to drafts
 *   ... --employee=123       limit to one employee id
 *   ... --apply              write the changes
 *
 * PAID / DISBURSED / COMPLETED slips are never touched. The current (open)
 * month is skipped unless --include-current-month is given. Employees with no salary structure are skipped and listed
 * (calculating them would create a default structure).
 */
import { prisma } from '../src/utils/db';
import payrollService from '../src/services/payrollService';

const args = process.argv.slice(2);
const arg = (name: string) => args.find(a => a.startsWith(`--${name}=`))?.split('=')[1];
const flag = (name: string) => args.includes(`--${name}`);

const apply = flag('apply');
const includeApproved = flag('include-approved');
const includeCurrentMonth = flag('include-current-month');
const employeeFilter = arg('employee') ? Number(arg('employee')) : undefined;

function parsePeriod(value: string | undefined, label: string): { year: number; month: number } {
  const m = /^(\d{4})-(\d{1,2})$/.exec(value || '');
  if (!m) throw new Error(`--${label}=YYYY-MM is required`);
  return { year: Number(m[1]), month: Number(m[2]) };
}

const PAID = ['PAID', 'DISBURSED', 'COMPLETED'];

async function main() {
  const from = parsePeriod(arg('from'), 'from');
  const to = parsePeriod(arg('to') || arg('from'), 'to');
  const nowIst = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  const openPeriod = nowIst.getUTCFullYear() * 12 + nowIst.getUTCMonth();
  const fromKey = from.year * 12 + from.month - 1;
  const toKey = Math.min(to.year * 12 + to.month - 1, includeCurrentMonth ? openPeriod : openPeriod - 1);

  console.log(`${apply ? 'APPLY' : 'DRY RUN'}: ${from.month}/${from.year} to ${(toKey % 12) + 1}/${Math.floor(toKey / 12)}` +
    `${includeApproved ? ', including APPROVED slips' : ''}${employeeFilter ? `, employee ${employeeFilter}` : ''}`);

  const slips = await prisma.payslip.findMany({
    where: employeeFilter ? { employeeId: employeeFilter } : {},
    orderBy: [{ year: 'asc' }, { month: 'asc' }, { employeeId: 'asc' }],
  });

  let changed = 0, same = 0, skipped = 0;
  const noStructure: number[] = [];
  for (const slip of slips) {
    const key = slip.year * 12 + slip.month - 1;
    if (key < fromKey || key > toKey) continue;
    const status = String(slip.status || '').toUpperCase();
    if (PAID.includes(status) || (status === 'APPROVED' && !includeApproved)) { skipped++; continue; }

    const structure = await prisma.salaryStructure.findUnique({ where: { employeeId: slip.employeeId } });
    if (!structure) { noStructure.push(slip.employeeId); skipped++; continue; }

    const calc = await payrollService.calculatePayroll(slip.employeeId, slip.month, slip.year);
    const oldNet = Number(slip.netSalary || 0);
    const diff = Math.round((calc.netSalary - oldNet) * 100) / 100;
    if (Math.abs(diff) < 0.01 && status !== 'APPROVED') { same++; continue; }
    changed++;
    console.log(`${slip.year}-${String(slip.month).padStart(2, '0')}  emp ${String(slip.employeeId).padEnd(6)} ${(slip.employeeName || '').padEnd(28)} ` +
      `${slip.status.padEnd(17)} net ${oldNet.toFixed(2).padStart(10)} -> ${calc.netSalary.toFixed(2).padStart(10)}  (${diff >= 0 ? '+' : ''}${diff.toFixed(2)})`);

    if (apply) {
      if (status === 'APPROVED') {
        await prisma.payslip.update({ where: { id: slip.id }, data: { status: 'Pending Approval' } });
      }
      await payrollService.savePayslip(calc);
    }
  }

  console.log(`\n${changed} to change, ${same} already correct, ${skipped} skipped (paid${includeApproved ? '' : ' or approved'}, or no salary structure).`);
  if (noStructure.length) console.log(`No salary structure (not calculated): employee ids ${[...new Set(noStructure)].join(', ')}`);
  if (!apply && changed) console.log('Nothing was written. Re-run with --apply to save.');
  if (apply && changed) console.log('Saved. Changed slips are now "Pending Approval" until HR approves them again.');
}

main()
  .catch(err => { console.error(err); process.exitCode = 1; })
  .finally(async () => { await prisma.$disconnect(); process.exit(); });
