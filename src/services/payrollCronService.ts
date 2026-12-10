import cron from 'node-cron';
import payrollService from './payrollService';

/**
 * Initializes the automated payroll cron job.
 * Runs daily at midnight IST to check if the current date is past the payroll cutoff/end-of-month,
 * and automatically triggers idempotent payroll generation for all active employees.
 */
export function initPayrollCron() {
  console.log('⏰ [Payroll Cron] Initializing automatic monthly payroll scheduler...');

  // Daily at 00:30 IST. Only the previous (closed) month is generated: a
  // current-month run would save partial attendance. Re-running daily keeps
  // unapproved slips in step with late corrections; approved or paid slips are
  // left alone by savePayslip.
  cron.schedule('30 0 * * *', async () => {
    try {
      const nowIst = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
      const currentMonth = nowIst.getUTCMonth() + 1;
      const currentYear = nowIst.getUTCFullYear();
      const targetMonth = currentMonth === 1 ? 12 : currentMonth - 1;
      const targetYear = currentMonth === 1 ? currentYear - 1 : currentYear;

      console.log(`🔄 [Payroll Cron] Running automated payroll check for ${targetMonth}/${targetYear}...`);
      const result = await payrollService.autoGenerateMonthlyPayroll(targetMonth, targetYear);
      console.log(`✅ [Payroll Cron] Automated run completed: ${result.processed} processed, ${result.skipped} skipped.`);
    } catch (error) {
      console.error('❌ [Payroll Cron] Automated payroll generation error:', error);
    }
  }, { timezone: 'Asia/Kolkata' });
}
