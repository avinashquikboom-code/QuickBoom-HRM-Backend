import { Router, Request, Response } from 'express';
import { prisma } from '../utils/db';
import { CommissionService } from '../services/commissionService';
import { createWebhookLog } from '../utils/commissionHelper';
import { logActivity } from '../utils/activityLogger';
import { checkWebhookIdempotency } from '../utils/webhookIdempotency';
import { recordStoreChange } from '../utils/storeAssignment';

const router = Router();

console.log('[Employee Webhook Controller] ✅ Loaded');

/**
 * Helper to safely extract candidate employee code / GUID / identifier from raw webhook payload
 */
export function extractEmployeeIdentifier(payload: any): string | null {
  if (!payload) return null;
  let data = payload.data || payload;
  if (Array.isArray(data)) data = data[0] || {};
  const employee = data.employee || payload.employee || data;

  const id =
    employee.employeeCode || employee.EmployeeCode ||
    employee.code ||
    employee.empCode ||
    employee.employeeID || employee.EmployeeID ||
    employee.employeeId || employee.EmployeeId ||
    employee.id ||
    data.employeeCode || data.EmployeeCode ||
    data.code ||
    data.empCode ||
    data.employeeID || data.EmployeeID ||
    data.employeeId || data.EmployeeId ||
    data.id ||
    payload.employeeCode ||
    payload.code ||
    payload.empCode ||
    payload.employeeID || payload.EmployeeID ||
    payload.employeeId || payload.EmployeeId ||
    payload.id;

  return id ? String(id).trim() : null;
}

function webhookEmployeeRecord(payload: any): any {
  let data = payload?.data ?? payload?.Data ?? payload;
  // Some HopKid deliveries wrap the record in a one-element array.
  if (Array.isArray(data)) data = data[0] ?? {};
  return data?.employee ?? data?.Employee ?? payload?.employee ?? payload?.Employee ?? data;
}

/**
 * HopKid sends the full name as `employeeName` (same shape as its employee list API,
 * see utils/employeeSync.ts). Older/test payloads used `name` or first/last name.
 */
export function extractEmployeeName(employee: any): string {
  if (!employee || typeof employee !== 'object') return '';
  const full =
    employee.employeeName || employee.EmployeeName ||
    employee.fullName ||
    employee.name ||
    `${employee.firstName || ''} ${employee.lastName || ''}`;
  return String(full).replace(/\s+/g, ' ').trim();
}

/** HopKid `isActive` flag → local status, or null when the payload doesn't say. */
function extractEmployeeStatus(employee: any): 'active' | 'inactive' | null {
  const raw = employee?.isActive ?? employee?.IsActive ?? employee?.active ?? employee?.Active;
  if (raw === undefined || raw === null) return null;
  if (typeof raw === 'string') return ['false', '0', 'no', 'inactive'].includes(raw.trim().toLowerCase()) ? 'inactive' : 'active';
  return raw ? 'active' : 'inactive';
}

function safeWebhookError(error: unknown): string {
  const err = error as { name?: unknown; code?: unknown } | null;
  const name = typeof err?.name === 'string' ? err.name.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 40) : 'Error';
  const code = typeof err?.code === 'string' ? err.code.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 40) : '';
  return code ? `${name}:${code}` : name;
}

function validateEmployeePayload(payload: any): { employee: any; identifier: string; name: string } {
  const employee = webhookEmployeeRecord(payload);
  const identifier = extractEmployeeIdentifier({ data: employee });
  const name = extractEmployeeName(employee);
  if (!identifier) throw new Error('Invalid employee webhook: missing external employee ID/code.');
  if (!name) throw new Error('Invalid employee webhook: missing employee name.');
  return { employee, identifier, name };
}

/**
 * Robust Store & Office resolver supporting all HopKid store payload variations
 */
export async function resolveStoreAndOffice(employeeData: any): Promise<{ storeId: number | null; officeId: number | null }> {
  if (!employeeData) return { storeId: null, officeId: null };

  const storeObj = employeeData.assignedStore || employeeData.AssignedStore || employeeData.store || employeeData.Store || employeeData.branch || employeeData.Branch || employeeData.outlet || employeeData.Outlet;

  let rawStoreId: any = employeeData.assignedStoreId || employeeData.assigned_store_id || 
                        employeeData.storeId || employeeData.storeID || employeeData.store_id || 
                        employeeData.branchId || employeeData.branch_id || employeeData.outletId ||
                        employeeData.BranchId || employeeData.CompanyBranchId || employeeData.branchID || employeeData.BranchID ||
                        (typeof storeObj === 'object' && storeObj !== null ? (storeObj.id || storeObj.storeId || storeObj.StoreId || storeObj.code) : null);

  let rawStoreName: any = employeeData.branchName || employeeData.storeName || employeeData.assignedStoreName ||
                          employeeData.BranchName || employeeData.CompanyName || employeeData.branch_name ||
                          (typeof storeObj === 'string' ? storeObj : (typeof storeObj === 'object' && storeObj !== null ? (storeObj.name || storeObj.Name) : null)) ||
                          employeeData.branch || employeeData.store || employeeData.outlet || employeeData.location;

  if (!rawStoreId && !rawStoreName && typeof employeeData === 'string') {
    rawStoreName = employeeData;
  }

  if (!rawStoreId && !rawStoreName) {
    return { storeId: null, officeId: null };
  }

  try {
    let store: any = null;

    if (rawStoreId && !isNaN(Number(rawStoreId))) {
      const numId = Number(rawStoreId);
      store = await prisma.store.findUnique({ where: { id: numId } }).catch(() => null);
    }

    if (!store && rawStoreId) {
      const idStr = String(rawStoreId).trim();
      store = await prisma.store.findFirst({
        where: {
          OR: [
            { code: { equals: idStr, mode: 'insensitive' } },
            { name: { equals: idStr, mode: 'insensitive' } }
          ]
        }
      }).catch(() => null);
    }

    if (!store && rawStoreName) {
      const nameStr = String(rawStoreName).trim();
      if (nameStr) {
        store = await prisma.store.findFirst({
          where: { name: { equals: nameStr, mode: 'insensitive' } }
        }).catch(() => null);
      }
    }

    // Do not create tenant/store records from unverified webhook labels. An
    // unmatched tenant stays unassigned and is reported through safe logs.

    if (!store) return { storeId: null, officeId: null };

    let office = await prisma.office.findFirst({
      where: {
        OR: [
          ...(store.code ? [{ code: store.code }] : []),
          { name: { equals: store.name, mode: 'insensitive' } }
        ]
      }
    }).catch(() => null);

    if (!office) {
      const baseCode = store.code || `OFF_${store.id}`;
      office = await prisma.office.create({
        data: {
          name: store.name,
          code: baseCode,
          address: store.address || store.name,
          latitude: store.latitude || 0.0,
          longitude: store.longitude || 0.0,
          maxPunchRadiusMeters: store.maxPunchRadiusMeters || 50.0,
        }
      }).catch(() => null);
    }

    return { storeId: store.id, officeId: office ? office.id : null };
  } catch (err: any) {
    console.error('[Store/Office Resolve Error]:', err.message);
    return { storeId: null, officeId: null };
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 7️⃣ EMPLOYEE CREATED - New employee from HopKid
// ═══════════════════════════════════════════════════════════════════════════

router.post('/created', async (req: Request, res: Response) => {
  const rawPayload = req.body;

  console.info('[Employee Webhook] Received', { eventType: 'EMPLOYEE_CREATED' });

  try {
    const idempotency = await checkWebhookIdempotency(rawPayload, 'EMPLOYEE_CREATED');
    if (idempotency.isDuplicate) {
      console.log(`[Employee Webhook] ℹ️ Duplicate event safely ignored (Key: ${idempotency.dedupKey})`);
      res.status(200).json({
        success: true,
        message: 'Webhook already processed',
        duplicate: true,
        dedupKey: idempotency.dedupKey,
      });
      return;
    }

    await processEmployeeCreated(rawPayload);

    res.status(200).json({
      success: true,
      message: 'Webhook processed successfully',
      duplicate: false,
    });
  } catch (err: any) {
    console.error('[Employee Webhook] Failed', { eventType: 'EMPLOYEE_CREATED', error: safeWebhookError(err) });
    res.status(500).json({
      success: false,
      message: 'Failed to process webhook.',
      error: 'PROCESSING_FAILED',
    });
  }
});

export async function processEmployeeCreated(payload: any): Promise<void> {
  try {
    console.log('[Process] Step 1: Extract employee identifier');

    const { employee, identifier: empCode, name: rawName } = validateEmployeePayload(payload);

    const data = payload.data || payload;
    const rawEmployeeId = employee.employeeID || employee.EmployeeID || employee.employeeId || employee.EmployeeId || employee.id;
    const hopkidEmployeeId = rawEmployeeId ? String(rawEmployeeId).toLowerCase() : null;

    const rawMobile = employee.mobileNo || employee.MobileNo || employee.mobileNumber || employee.MobileNumber || employee.phone || employee.phoneNumber || employee.contactNo;
    const mobileNumber = rawMobile ? String(rawMobile).trim() : null;

    const rawComm = employee.commissionRate !== undefined ? employee.commissionRate : employee.CommissionRate !== undefined ? employee.CommissionRate :
                    (employee.commissionPercentage !== undefined ? employee.commissionPercentage : employee.CommissionPercentage !== undefined ? employee.CommissionPercentage :
                    (employee.commission !== undefined ? employee.commission : 0));
    const commissionRate = isNaN(Number(rawComm)) ? 0 : Number(rawComm);

    const rawSalary = employee.basicSalary ?? employee.BasicSalary ?? employee.salary ?? employee.Salary ?? employee.basicPay ?? employee.grossSalary ?? employee.GrossSalary;
    const basicSalary = rawSalary !== undefined && rawSalary !== null ? Number(rawSalary) : 0;

    const { storeId, officeId } = await resolveStoreAndOffice(employee);

    console.info('[Employee Webhook] Validated', { eventType: 'EMPLOYEE_CREATED', storeMapped: storeId !== null });

    const existing = await prisma.employee.findFirst({
      where: {
        OR: [
          { employeeCode: { equals: empCode, mode: 'insensitive' as any } },
          ...(hopkidEmployeeId ? [{ employeeID: { equals: hopkidEmployeeId, mode: 'insensitive' as any } }] : [])
        ]
      }
    }).catch(() => null);

    if (existing) {
      console.info('[Employee Webhook] Existing employee matched; applying update');
      await processEmployeeUpdated(payload);
      return;
    }

    console.log('[Process] ✅ New employee, creating...');

    const nameParts = rawName.split(' ');
    const status = extractEmployeeStatus(employee) ?? 'active';
    const firstName = nameParts[0] || 'HopKid';
    const lastName = nameParts.slice(1).join(' ') || 'Employee';

    const designation = employee.designation || employee.Designation || employee.role || employee.Role || null;

    const rawJoiningDate = employee.joiningDate || employee.JoiningDate || employee.dateOfJoining || employee.DateOfJoining || employee.dateofJoining ||
                           employee.joining_date || employee.date_of_joining || employee.joinDate ||
                           employee.date_joined || data.joiningDate || data.dateOfJoining ||
                           data.dateofJoining || data.joining_date || data.date_of_joining || data.joinDate;
    let joiningDate: Date | null = rawJoiningDate ? new Date(rawJoiningDate) : null;
    if (joiningDate && isNaN(joiningDate.getTime())) {
      joiningDate = null;
    }

    const newEmployee = await prisma.employee.create({
      data: {
        employeeID: hopkidEmployeeId,
        employeeCode: empCode,
        firstName,
        lastName,
        mobileNumber,
        designation,
        commissionPercentage: commissionRate,
        joiningDate,
        storeId,
        officeId,
        status,
        source: 'HOPKID'
      }
    });

    await recordStoreChange(newEmployee.id, null, newEmployee.storeId, { changeSource: 'WEBHOOK', reason: 'Seeded from HopKid on employee creation' });

    console.info('[Employee Webhook] Employee persisted', { eventType: 'EMPLOYEE_CREATED', storeMapped: newEmployee.storeId !== null });

    if (basicSalary > 0) {
      console.log(`[Process] Creating Salary Structure with basicSalary: ₹${basicSalary}`);
      await prisma.salaryStructure.upsert({
        where: { employeeId: newEmployee.id },
        update: {
          basicSalary: basicSalary,
          grossSalary: basicSalary,
          monthlySalary: basicSalary,
          updatedAt: new Date()
        },
        create: {
          employeeId: newEmployee.id,
          basicSalary: basicSalary,
          grossSalary: basicSalary,
          monthlySalary: basicSalary,
        }
      });
    }

    const month = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
    const calculation = await CommissionService.calculateMonthlyCommission(newEmployee.id, month);
    await CommissionService.upsertMonthlyCommission(newEmployee.id, month, calculation);

    await createWebhookLog({
      eventType: 'EMPLOYEE_CREATED',
      status: 'SUCCESS',
      payload: payload,
      employeeId: newEmployee.id
    });

    logActivity({
      actorName: 'HopKid ERP Gateway',
      actorRole: 'HOPKID_SYSTEM',
      source: 'HOPKID_WEBHOOK',
      action: 'EMPLOYEE_CREATED',
      entityType: 'Employee',
      entityId: newEmployee.id,
      description: 'HopKid employee record created',
      metadata: { eventType: 'EMPLOYEE_CREATED' },
      status: 'SUCCESS'
    }).catch(() => null);

    console.log('\n╔════════════════════════════════════════════════════════════╗');
    console.log('║ [EMPLOYEE CREATED] ✅ COMPLETE                             ║');

    console.log('╚════════════════════════════════════════════════════════════╝\n');

  } catch (error: any) {
    console.error('[Employee Webhook] Processing failed', { eventType: 'EMPLOYEE_CREATED', error: safeWebhookError(error) });
    await createWebhookLog({
      eventType: 'EMPLOYEE_CREATED',
      status: 'FAILED',
      payload: payload,
      errorMessage: safeWebhookError(error)
    });
    throw error;
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 8️⃣ EMPLOYEE UPDATED - Salary, commission rate, mobile, or store changes
// ═══════════════════════════════════════════════════════════════════════════

router.post('/updated', async (req: Request, res: Response) => {
  const rawPayload = req.body;

  console.info('[Employee Webhook] Received', { eventType: 'EMPLOYEE_UPDATED' });

  try {
    const idempotency = await checkWebhookIdempotency(rawPayload, 'EMPLOYEE_UPDATED');
    if (idempotency.isDuplicate) {
      console.log(`[Employee Webhook] ℹ️ Duplicate event safely ignored (Key: ${idempotency.dedupKey})`);
      res.status(200).json({
        success: true,
        message: 'Webhook already processed',
        duplicate: true,
        dedupKey: idempotency.dedupKey,
      });
      return;
    }

    await processEmployeeUpdated(rawPayload);

    res.status(200).json({
      success: true,
      message: 'Webhook processed successfully',
      duplicate: false,
    });
  } catch (err: any) {
    console.error('[Employee Webhook] Failed', { eventType: 'EMPLOYEE_UPDATED', error: safeWebhookError(err) });
    res.status(500).json({
      success: false,
      message: 'Failed to process webhook.',
      error: 'PROCESSING_FAILED',
    });
  }
});

export async function processEmployeeUpdated(payload: any): Promise<void> {
  try {
    console.log('[Update] Step 1: Extract employee identifier');

    const { employee, identifier: empCode, name } = validateEmployeePayload(payload);

    const data = payload.data || payload;
    const rawEmployeeId = employee.employeeID || employee.EmployeeID || employee.employeeId || employee.EmployeeId || employee.id;
    const hopkidEmployeeId = rawEmployeeId ? String(rawEmployeeId).toLowerCase() : null;

    let existingEmployee = await prisma.employee.findFirst({
      where: {
        OR: [
          { employeeCode: { equals: empCode, mode: 'insensitive' as any } },
          ...(hopkidEmployeeId ? [{ employeeID: { equals: hopkidEmployeeId, mode: 'insensitive' as any } }] : [])
        ]
      }
    });

    if (!existingEmployee) {
      console.info('[Employee Webhook] Update target missing; creating employee record');
      await processEmployeeCreated(payload);
      return;
    }

    console.info('[Employee Webhook] Update target found');

    const updateData: any = {};
    const changes: string[] = [];

    if (name) {
      const nameParts = name.split(' ');
      const newFirst = nameParts[0] || existingEmployee.firstName;
      const newLast = nameParts.slice(1).join(' ') || existingEmployee.lastName;

      if (newFirst !== existingEmployee.firstName || newLast !== existingEmployee.lastName) {
        updateData.firstName = newFirst;
        updateData.lastName = newLast;
        changes.push('Name');
      }
    }

    const rawMobile = employee.mobileNo || employee.MobileNo || employee.mobileNumber || employee.MobileNumber || employee.phone || employee.phoneNumber || employee.contactNo;
    if (rawMobile !== undefined && rawMobile !== null) {
      const cleanMobile = String(rawMobile).trim();
      if (cleanMobile !== existingEmployee.mobileNumber) {
        updateData.mobileNumber = cleanMobile;
        changes.push('Mobile number');
      }
    }

    const rawComm = employee.commissionRate !== undefined ? employee.commissionRate : employee.CommissionRate !== undefined ? employee.CommissionRate :
                    (employee.commissionPercentage !== undefined ? employee.commissionPercentage : employee.CommissionPercentage !== undefined ? employee.CommissionPercentage :
                    (employee.commission !== undefined ? employee.commission : undefined));
    if (rawComm !== undefined && rawComm !== null) {
      const newRate = isNaN(Number(rawComm)) ? 0 : Number(rawComm);
      if (newRate !== existingEmployee.commissionPercentage) {
        updateData.commissionPercentage = newRate;
        changes.push('Commission rate');
      }
    }

    if (employee.designation !== undefined || employee.Designation !== undefined || employee.role !== undefined || employee.Role !== undefined) {
      const newDesig = employee.designation || employee.Designation || employee.role || employee.Role || null;
      if (newDesig !== existingEmployee.designation) {
        updateData.designation = newDesig;
        changes.push('Designation');
      }
    }

    const newStatus = extractEmployeeStatus(employee);
    if (newStatus && newStatus !== existingEmployee.status) {
      updateData.status = newStatus;
      changes.push('Status');
    }

    if (hopkidEmployeeId && !existingEmployee.employeeID) {
      updateData.employeeID = hopkidEmployeeId;
      changes.push('HopKid ID linked');
    }

    // HRM owns the store assignment once an employee exists locally. The
    // provider webhook is only used to seed a store at creation time; it must
    // never add, clear, or replace an existing store/office assignment.

    const rawJoiningDate = employee.joiningDate || employee.JoiningDate || employee.dateOfJoining || employee.DateOfJoining || employee.dateofJoining || employee.dateofjoining ||
                           employee.joining_date || employee.date_of_joining || employee.joinDate ||
                           employee.date_joined || data.joiningDate || data.dateOfJoining ||
                           data.dateofJoining || data.joining_date || data.date_of_joining || data.joinDate;
    if (rawJoiningDate !== undefined && rawJoiningDate !== null) {
      const parsedJoiningDate = new Date(rawJoiningDate);
      if (!isNaN(parsedJoiningDate.getTime())) {
        updateData.joiningDate = parsedJoiningDate;
        changes.push('Joining date');
      }
    }

    const rawSalary = employee.basicSalary ?? employee.BasicSalary ?? employee.salary ?? employee.Salary ?? employee.basicPay ?? employee.grossSalary ?? employee.GrossSalary;
    if (rawSalary !== undefined && rawSalary !== null) {
      const newSalary = Number(rawSalary);
      changes.push('Salary');

      await prisma.salaryStructure.upsert({
        where: { employeeId: existingEmployee.id },
        update: {
          basicSalary: newSalary,
          grossSalary: newSalary,
          monthlySalary: newSalary,
          updatedAt: new Date()
        },
        create: {
          employeeId: existingEmployee.id,
          basicSalary: newSalary,
          grossSalary: newSalary,
          monthlySalary: newSalary
        }
      });
    }

    if (changes.length > 0) {
      console.info('[Employee Webhook] Changes applied', { changeCount: changes.length });
      updateData.updatedAt = new Date();

      await prisma.employee.update({
        where: { id: existingEmployee.id },
        data: updateData
      });
    }

    if (updateData.commissionPercentage !== undefined) {
      const month = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
      const calculation = await CommissionService.calculateMonthlyCommission(
        existingEmployee.id,
        month
      );

      await CommissionService.upsertMonthlyCommission(
        existingEmployee.id,
        month,
        calculation
      );
    }

    await createWebhookLog({
      eventType: 'EMPLOYEE_UPDATED',
      status: 'SUCCESS',
      payload: payload,
      employeeId: existingEmployee.id
    });

    console.log('\n╔════════════════════════════════════════════════════════════╗');
    console.log('║ [EMPLOYEE UPDATED] ✅ COMPLETE                             ║');
    console.log('╚════════════════════════════════════════════════════════════╝\n');

  } catch (error: any) {
    console.error('[Employee Webhook] Processing failed', { eventType: 'EMPLOYEE_UPDATED', error: safeWebhookError(error) });
    await createWebhookLog({
      eventType: 'EMPLOYEE_UPDATED',
      status: 'FAILED',
      payload: payload,
      errorMessage: safeWebhookError(error)
    });
    throw error;
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 9️⃣ EMPLOYEE DELETED - Soft delete/deactivate
// ═══════════════════════════════════════════════════════════════════════════

router.post('/deleted', async (req: Request, res: Response) => {
  const rawPayload = req.body;

  console.info('[Employee Webhook] Received', { eventType: 'EMPLOYEE_DELETED' });

  try {
    const idempotency = await checkWebhookIdempotency(rawPayload, 'EMPLOYEE_DELETED');
    if (idempotency.isDuplicate) {
      console.log(`[Employee Webhook] ℹ️ Duplicate event safely ignored (Key: ${idempotency.dedupKey})`);
      res.status(200).json({
        success: true,
        message: 'Webhook already processed',
        duplicate: true,
        dedupKey: idempotency.dedupKey,
      });
      return;
    }

    await processEmployeeDeleted(rawPayload);

    res.status(200).json({
      success: true,
      message: 'Webhook processed successfully',
      duplicate: false,
    });
  } catch (err: any) {
    console.error('[Employee Webhook] Failed', { eventType: 'EMPLOYEE_DELETED', error: safeWebhookError(err) });
    res.status(500).json({
      success: false,
      message: 'Failed to process webhook.',
      error: 'PROCESSING_FAILED',
    });
  }
});

export async function processEmployeeDeleted(payload: any): Promise<void> {
  try {
    console.log('[Delete] Step 1: Extract employee identifier from payload');

    const identifier = extractEmployeeIdentifier(payload);
    if (!identifier) throw new Error('Invalid employee deleted webhook: missing external employee ID/code.');

    console.info('[Employee Webhook] Delete target resolved');

    // ═════════════════════════════════════════════════════════════════════════
    // STEP 2: FIND EXISTING EMPLOYEE BEFORE DEACTIVATION
    // ═════════════════════════════════════════════════════════════════════════

    const existingEmployee = await prisma.employee.findFirst({
      where: {
        OR: [
          { employeeCode: { equals: identifier, mode: 'insensitive' as any } },
          { employeeID: { equals: identifier, mode: 'insensitive' as any } },
          ...(identifier.length >= 7 ? [{ mobileNumber: { contains: identifier.slice(-10) } }] : [])
        ]
      },
      include: { store: true, office: true }
    });

    if (!existingEmployee) {
      console.info('[Employee Webhook] Delete target not found');
      await createWebhookLog({
        eventType: 'EMPLOYEE_DELETED',
        status: 'SUCCESS',
        payload: payload,
        errorMessage: 'EMPLOYEE_NOT_FOUND'
      });
      return;
    }

    console.info('[Employee Webhook] Delete target found');

    // ═════════════════════════════════════════════════════════════════════════
    // STEP 3: CREATE WEBHOOK LOG LINKED TO AUTHORITATIVE EMPLOYEE RECORD
    // ═════════════════════════════════════════════════════════════════════════

    await createWebhookLog({
      eventType: 'EMPLOYEE_DELETED',
      status: 'SUCCESS',
      payload: payload,
      employeeId: existingEmployee.id
    });

    // ═════════════════════════════════════════════════════════════════════════
    // STEP 4: MARK EMPLOYEE INACTIVE (SOFT DELETE) - PRESERVE ALL HISTORICAL DATA
    // ═════════════════════════════════════════════════════════════════════════

    await prisma.employee.update({
      where: { id: existingEmployee.id },
      data: {
        status: 'inactive',
        updatedAt: new Date()
      }
    });

    console.log('\n╔════════════════════════════════════════════════════════════╗');
    console.log('║ [EMPLOYEE DELETED] ✅ COMPLETE                             ║');

    console.info('[Employee Webhook] Employee deactivated', { eventType: 'EMPLOYEE_DELETED' });
    console.log('╚════════════════════════════════════════════════════════════╝\n');

  } catch (error: any) {
    console.error('[Employee Webhook] Processing failed', { eventType: 'EMPLOYEE_DELETED', error: safeWebhookError(error) });
    await createWebhookLog({
      eventType: 'EMPLOYEE_DELETED',
      status: 'FAILED',
      payload: payload,
      errorMessage: safeWebhookError(error)
    });
    throw error;
  }
}

export default router;
