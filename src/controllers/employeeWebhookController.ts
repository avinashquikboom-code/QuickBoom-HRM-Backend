import { defaultPOSCredential } from '../pos/storeCredentials';
import { Router, Request, Response } from 'express';
import { prisma } from '../utils/db';
import { CommissionService } from '../services/commissionService';
import { createWebhookLog } from '../utils/commissionHelper';
import { logActivity } from '../utils/activityLogger';
import { checkWebhookIdempotency } from '../utils/webhookIdempotency';
import userSessionService from '../services/userSessionService';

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
    employee.employeeCode ||
    employee.code ||
    employee.empCode ||
    employee.employeeID ||
    employee.employeeId ||
    employee.id ||
    data.employeeCode ||
    data.code ||
    data.empCode ||
    data.employeeID ||
    data.employeeId ||
    data.id ||
    payload.employeeCode ||
    payload.code ||
    payload.empCode ||
    payload.employeeID ||
    payload.employeeId ||
    payload.id;

  return id ? String(id).trim() : null;
}

/**
 * HopKid's stable employee GUID. Real v1 deliveries send `data.employee.employeeId`
 * (lower-case d); older code only read `employeeID`/`id`, so the GUID was never stored.
 */
export function extractHopkidEmployeeGuid(employee: any): string | null {
  const raw = employee?.employeeId ?? employee?.employeeID ?? employee?.EmployeeId ?? employee?.EmployeeID ?? employee?.id;
  if (raw === undefined || raw === null) return null;
  const value = String(raw).trim().toLowerCase();
  return value || null;
}

/** HopKid sends "0" or blanks when no phone is on file; treat those as missing. */
export function normalizeHopkidMobile(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  const value = String(raw).trim();
  return /^\+?\d{7,15}$/.test(value.replace(/[\s-]/g, '')) ? value : null;
}

function webhookEmployeeRecord(payload: any): any {
  let data = payload?.data ?? payload;
  // Some HopKid deliveries wrap the record in a one-element array.
  if (Array.isArray(data)) data = data[0] ?? {};
  return data?.employee ?? payload?.employee ?? data;
}

/**
 * HopKid sends the full name as `employeeName` (same shape as its employee list API,
 * see utils/employeeSync.ts). Older/test payloads used `name` or first/last name.
 */
export function extractEmployeeName(employee: any): string {
  if (!employee || typeof employee !== 'object') return '';
  const full =
    employee.employeeName ||
    employee.EmployeeName ||
    employee.fullName ||
    employee.name ||
    `${employee.firstName || ''} ${employee.lastName || ''}`;
  return String(full).replace(/\s+/g, ' ').trim();
}

/** HopKid `isActive` flag → local status, or null when the payload doesn't say. */
function extractEmployeeStatus(employee: any): 'active' | 'inactive' | null {
  const raw = employee?.isActive ?? employee?.IsActive ?? employee?.active;
  if (raw === undefined || raw === null) return null;
  if (typeof raw === 'string') return ['false', '0', 'no', 'inactive'].includes(raw.trim().toLowerCase()) ? 'inactive' : 'active';
  return raw ? 'active' : 'inactive';
}

function validateEmployeePayload(payload: any): { employee: any; identifier: string; name: string } {
  const employee = webhookEmployeeRecord(payload);
  const identifier = extractEmployeeIdentifier({ data: employee });
  const name = extractEmployeeName(employee);
  if (!identifier) throw new Error('Invalid employee webhook: missing external employee ID/code.');
  if (!name) throw new Error('Invalid employee webhook: missing employee name.');
  return { employee, identifier, name };
}

/** Keep the linked login account in step with HopKid employment status. */
async function syncLinkedUserAccess(userId: number | null | undefined, status: string): Promise<void> {
  if (!userId) return;
  const isActive = status === 'active';
  await prisma.user.update({ where: { id: userId }, data: { isActive } });
  if (!isActive) await userSessionService.revokeAllSessions(userId);
}

/**
 * Robust Store & Office resolver supporting all HopKid store payload variations
 */
export async function resolveStoreAndOffice(employeeData: any): Promise<{ storeId: number | null; officeId: number | null }> {
  if (!employeeData) return { storeId: null, officeId: null };

  const storeObj = employeeData.assignedStore || employeeData.store || employeeData.branch || employeeData.outlet;

  let rawStoreId: any = employeeData.assignedStoreId || employeeData.assigned_store_id || 
                        employeeData.storeId || employeeData.storeID || employeeData.store_id || 
                        employeeData.branchId || employeeData.branch_id || employeeData.outletId ||
                        (typeof storeObj === 'object' && storeObj !== null ? (storeObj.id || storeObj.storeId || storeObj.code) : null);

  let rawStoreName: any = employeeData.branchName || employeeData.storeName || employeeData.assignedStoreName ||
                          (typeof storeObj === 'string' ? storeObj : (typeof storeObj === 'object' && storeObj !== null ? storeObj.name : null)) ||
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

    const displayName = rawStoreName ? String(rawStoreName).trim() : (rawStoreId ? `Store ${rawStoreId}` : 'Main Store');
    if (!store && displayName) {
      const baseCode = displayName.replace(/[^a-zA-Z0-9]/g, '').substring(0, 10).toUpperCase() || 'STORE';
      const randomSuffix = Math.random().toString(36).substring(2, 7).toUpperCase();
      store = await prisma.store.create({
        data: {
          name: displayName,
          code: `${baseCode}_${randomSuffix}`,
          posCredential: { create: await defaultPOSCredential() },
        }
      });
      console.log(`[Store Resolve] ✅ Auto-created missing Store "${displayName}" (ID: ${store.id})`);
    }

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

  console.log('\n╔════════════════════════════════════════════════════════════╗');
  console.log('║ [EMPLOYEE CREATED] Webhook received                        ║');
  console.log('╚════════════════════════════════════════════════════════════╝');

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
    console.error('[Employee Created] ❌ Error:', err.message);
    res.status(500).json({
      success: false,
      message: 'Failed to process webhook.',
      error: err.message,
    });
  }
});

export async function processEmployeeCreated(payload: any): Promise<void> {
  try {
    console.log('[Process] Step 1: Extract employee identifier');

    const { employee, identifier: empCode, name: rawName } = validateEmployeePayload(payload);

    const data = payload.data || payload;
    const hopkidEmployeeId = extractHopkidEmployeeGuid(employee);

    const mobileNumber = normalizeHopkidMobile(employee.mobileNo ?? employee.mobileNumber ?? employee.phone ?? employee.phoneNumber ?? employee.contactNo);

    const rawComm = employee.commissionRate !== undefined ? employee.commissionRate :
                    (employee.commissionPercentage !== undefined ? employee.commissionPercentage :
                    (employee.commission !== undefined ? employee.commission : 0));
    const commissionRate = isNaN(Number(rawComm)) ? 0 : Number(rawComm);

    const rawSalary = employee.basicSalary || employee.salary || employee.basicPay || employee.grossSalary;
    const basicSalary = rawSalary !== undefined && rawSalary !== null ? Number(rawSalary) : 0;

    const { storeId, officeId } = await resolveStoreAndOffice(employee);

    console.log('[Process] ✅ Valid employee payload:', {
      name: employee.name || `${employee.firstName || ''} ${employee.lastName || ''}`.trim(),
      code: empCode,
      phone: mobileNumber,
      commissionRate: commissionRate,
      salary: basicSalary,
      storeId: storeId
    });

    const existing = await prisma.employee.findFirst({
      where: {
        OR: [
          ...(hopkidEmployeeId ? [{ employeeID: { equals: hopkidEmployeeId, mode: 'insensitive' as any } }] : []),
          { employeeCode: { equals: empCode, mode: 'insensitive' as any } }
        ]
      }
    }).catch(() => null);

    if (existing) {
      console.log('[Process] ⚠️ Employee already exists, applying payload as update:', existing.id);
      await processEmployeeUpdated(payload);
      return;
    }

    console.log('[Process] ✅ New employee, creating...');

    const nameParts = rawName.split(' ');
    const status = extractEmployeeStatus(employee) ?? 'active';
    const firstName = nameParts[0] || 'HopKid';
    const lastName = nameParts.slice(1).join(' ') || 'Employee';

    const designation = employee.designation || employee.role || null;

    const rawJoiningDate = employee.joiningDate || employee.dateOfJoining || employee.dateofJoining ||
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

    console.log('[Process] ✅ Employee created:', {
      id: newEmployee.id,
      name: `${newEmployee.firstName} ${newEmployee.lastName}`,
      code: newEmployee.employeeCode,
      mobile: newEmployee.mobileNumber,
      commission: newEmployee.commissionPercentage
    });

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
      description: `HopKid Employee Created: ${newEmployee.firstName} ${newEmployee.lastName} (${newEmployee.employeeCode})`,
      metadata: payload,
      status: 'SUCCESS'
    }).catch(() => null);

    console.log('\n╔════════════════════════════════════════════════════════════╗');
    console.log('║ [EMPLOYEE CREATED] ✅ COMPLETE                             ║');
    console.log(`║ Employee: ${newEmployee.firstName} ${newEmployee.lastName} (${newEmployee.employeeCode})`);
    console.log('╚════════════════════════════════════════════════════════════╝\n');

  } catch (error: any) {
    console.error('[Process] 💥 FATAL ERROR:', error.message);
    await createWebhookLog({
      eventType: 'EMPLOYEE_CREATED',
      status: 'FAILED',
      payload: payload,
      errorMessage: error.message
    });
    throw error;
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 8️⃣ EMPLOYEE UPDATED - Salary, commission rate, mobile, or store changes
// ═══════════════════════════════════════════════════════════════════════════

router.post('/updated', async (req: Request, res: Response) => {
  const rawPayload = req.body;

  console.log('\n╔════════════════════════════════════════════════════════════╗');
  console.log('║ [EMPLOYEE UPDATED] Webhook received                        ║');
  console.log('╚════════════════════════════════════════════════════════════╝');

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
    console.error('[Employee Update] ❌ Error:', err.message);
    res.status(500).json({
      success: false,
      message: 'Failed to process webhook.',
      error: err.message,
    });
  }
});

export async function processEmployeeUpdated(payload: any): Promise<void> {
  try {
    console.log('[Update] Step 1: Extract employee identifier');

    const { employee, identifier: empCode, name } = validateEmployeePayload(payload);

    const data = payload.data || payload;
    const hopkidEmployeeId = extractHopkidEmployeeGuid(employee);

    let existingEmployee = await prisma.employee.findFirst({
      where: {
        OR: [
          ...(hopkidEmployeeId ? [{ employeeID: { equals: hopkidEmployeeId, mode: 'insensitive' as any } }] : []),
          { employeeCode: { equals: empCode, mode: 'insensitive' as any } }
        ]
      }
    });

    if (!existingEmployee) {
      console.warn('[Update] ⚠️ Employee not found, creating new via processEmployeeCreated...');
      await processEmployeeCreated(payload);
      return;
    }

    const currentName = `${existingEmployee.firstName} ${existingEmployee.lastName}`;
    console.log('[Update] ✅ Employee found:', currentName);

    const updateData: any = {};
    const changes: string[] = [];

    if (name) {
      const nameParts = name.split(' ');
      const newFirst = nameParts[0] || existingEmployee.firstName;
      const newLast = nameParts.slice(1).join(' ') || existingEmployee.lastName;

      if (newFirst !== existingEmployee.firstName || newLast !== existingEmployee.lastName) {
        updateData.firstName = newFirst;
        updateData.lastName = newLast;
        changes.push(`Name: ${currentName} → ${name}`);
      }
    }

    const cleanMobile = normalizeHopkidMobile(employee.mobileNo ?? employee.mobileNumber ?? employee.phone ?? employee.phoneNumber ?? employee.contactNo);
    if (cleanMobile) {
      if (cleanMobile !== existingEmployee.mobileNumber) {
        updateData.mobileNumber = cleanMobile;
        changes.push(`Phone: ${existingEmployee.mobileNumber || 'N/A'} → ${cleanMobile}`);
      }
    }

    const rawComm = employee.commissionRate !== undefined ? employee.commissionRate :
                    (employee.commissionPercentage !== undefined ? employee.commissionPercentage :
                    (employee.commission !== undefined ? employee.commission : undefined));
    if (rawComm !== undefined && rawComm !== null) {
      const newRate = isNaN(Number(rawComm)) ? 0 : Number(rawComm);
      if (newRate !== existingEmployee.commissionPercentage) {
        updateData.commissionPercentage = newRate;
        changes.push(`Commission: ${existingEmployee.commissionPercentage}% → ${newRate}%`);
      }
    }

    if (employee.designation !== undefined || employee.role !== undefined) {
      const newDesig = employee.designation || employee.role || null;
      if (newDesig !== existingEmployee.designation) {
        updateData.designation = newDesig;
        changes.push(`Designation: ${existingEmployee.designation || 'N/A'} → ${newDesig}`);
      }
    }

    const newStatus = extractEmployeeStatus(employee);
    if (newStatus && newStatus !== existingEmployee.status) {
      updateData.status = newStatus;
      changes.push(`Status: ${existingEmployee.status} → ${newStatus}`);
    }

    if (hopkidEmployeeId && !existingEmployee.employeeID) {
      updateData.employeeID = hopkidEmployeeId;
      changes.push(`HopKid ID linked: ${hopkidEmployeeId}`);
    }

    const { storeId, officeId } = await resolveStoreAndOffice(employee);
    if (storeId !== null && storeId !== existingEmployee.storeId) {
      updateData.storeId = storeId;
      if (officeId) updateData.officeId = officeId;
      changes.push(`Store/Branch ID: ${existingEmployee.storeId || 'None'} → ${storeId}`);
    }

    const rawJoiningDate = employee.joiningDate || employee.dateOfJoining || employee.dateofJoining ||
                           employee.joining_date || employee.date_of_joining || employee.joinDate ||
                           employee.date_joined || data.joiningDate || data.dateOfJoining ||
                           data.dateofJoining || data.joining_date || data.date_of_joining || data.joinDate;
    if (rawJoiningDate !== undefined && rawJoiningDate !== null) {
      const parsedJoiningDate = new Date(rawJoiningDate);
      if (!isNaN(parsedJoiningDate.getTime())) {
        updateData.joiningDate = parsedJoiningDate;
        changes.push(`Joining Date: ${parsedJoiningDate.toISOString()}`);
      }
    }

    const rawSalary = employee.basicSalary || employee.salary || employee.basicPay || employee.grossSalary;
    // Salary is HRM-managed once a structure exists; HopKid only seeds it.
    const hasSalaryStructure = await prisma.salaryStructure.findUnique({ where: { employeeId: existingEmployee.id }, select: { id: true } });
    if (rawSalary !== undefined && rawSalary !== null && !hasSalaryStructure && Number(rawSalary) > 0) {
      const newSalary = Number(rawSalary);
      changes.push(`Salary seeded: ₹${newSalary}`);

      await prisma.salaryStructure.create({
        data: {
          employeeId: existingEmployee.id,
          basicSalary: newSalary,
          grossSalary: newSalary,
          monthlySalary: newSalary
        }
      });
    }

    if (changes.length > 0) {
      console.log('[Update] ✅ Changes applied:', changes);
      updateData.updatedAt = new Date();

      await prisma.employee.update({
        where: { id: existingEmployee.id },
        data: updateData
      });
    }

    if (updateData.status) await syncLinkedUserAccess(existingEmployee.userId, updateData.status);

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
    console.error('[Update] 💥 FATAL ERROR:', error.message);
    await createWebhookLog({
      eventType: 'EMPLOYEE_UPDATED',
      status: 'FAILED',
      payload: payload,
      errorMessage: error.message
    });
    throw error;
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 9️⃣ EMPLOYEE DELETED - Soft delete/deactivate
// ═══════════════════════════════════════════════════════════════════════════

router.post('/deleted', async (req: Request, res: Response) => {
  const rawPayload = req.body;

  console.log('\n╔════════════════════════════════════════════════════════════╗');
  console.log('║ [EMPLOYEE DELETED] Webhook received                        ║');
  console.log('╚════════════════════════════════════════════════════════════╝');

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
    console.error('[Employee Delete] ❌ Error:', err.message);
    res.status(500).json({
      success: false,
      message: 'Failed to process webhook.',
      error: err.message,
    });
  }
});

export async function processEmployeeDeleted(payload: any): Promise<void> {
  try {
    console.log('[Delete] Step 1: Extract employee identifier from payload');

    const identifier = extractEmployeeIdentifier(payload);
    if (!identifier) throw new Error('Invalid employee deleted webhook: missing external employee ID/code.');
    const deletedGuid = extractHopkidEmployeeGuid(webhookEmployeeRecord(payload));

    console.log('[Delete] Target employee identifier:', identifier);

    // ═════════════════════════════════════════════════════════════════════════
    // STEP 2: FIND EXISTING EMPLOYEE BEFORE DEACTIVATION
    // ═════════════════════════════════════════════════════════════════════════

    const existingEmployee = await prisma.employee.findFirst({
      where: {
        OR: [
          ...(deletedGuid ? [{ employeeID: { equals: deletedGuid, mode: 'insensitive' as any } }] : []),
          { employeeCode: { equals: identifier, mode: 'insensitive' as any } },
          { employeeID: { equals: identifier, mode: 'insensitive' as any } },
          ...(identifier.length >= 7 ? [{ mobileNumber: { contains: identifier.slice(-10) } }] : [])
        ]
      },
      include: { store: true, office: true }
    });

    if (!existingEmployee) {
      console.warn('[Delete] ⚠️ Employee not found in local DB:', identifier);
      await createWebhookLog({
        eventType: 'EMPLOYEE_DELETED',
        status: 'SUCCESS',
        payload: payload,
        errorMessage: `Employee not found for identifier "${identifier}"`
      });
      return;
    }

    const empName = `${existingEmployee.firstName} ${existingEmployee.lastName}`.trim();
    console.log('[Delete] ✅ Employee found in DB BEFORE deactivation:', {
      id: existingEmployee.id,
      name: empName,
      code: existingEmployee.employeeCode,
      store: existingEmployee.store?.name
    });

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
    await syncLinkedUserAccess(existingEmployee.userId, 'inactive');

    console.log('\n╔════════════════════════════════════════════════════════════╗');
    console.log('║ [EMPLOYEE DELETED] ✅ COMPLETE                             ║');
    console.log(`║ Employee: ${empName} (${existingEmployee.employeeCode})`);
    console.log('║ Status: INACTIVE (soft deleted)                            ║');
    console.log('╚════════════════════════════════════════════════════════════╝\n');

  } catch (error: any) {
    console.error('[Delete] 💥 FATAL ERROR:', error.message);
    await createWebhookLog({
      eventType: 'EMPLOYEE_DELETED',
      status: 'FAILED',
      payload: payload,
      errorMessage: error.message
    });
    throw error;
  }
}

export default router;
