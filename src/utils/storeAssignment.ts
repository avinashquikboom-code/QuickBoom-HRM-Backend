import { Prisma } from '@prisma/client';
import { prisma } from './db';

export type StoreChangeSource = 'ADMIN' | 'API' | 'WEBHOOK' | 'BACKGROUND_JOB';

export interface StoreChangeContext {
  changeSource: StoreChangeSource;
  actor?: { id?: number | string | null; email?: string | null; role?: string | null } | null;
  reason: string;
}

/**
 * Reads a storeId from a request body. `undefined` means "not sent, keep the
 * current assignment", `null` means "explicitly unassign".
 */
export function parseStoreIdInput(raw: unknown): number | null | undefined | 'invalid' {
  if (raw === undefined) return undefined;
  if (raw === null || raw === '') return null;
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : 'invalid';
}

/** The active store mirrored by an office (matched by code, then by name). */
export async function findStoreIdForOffice(officeId: number): Promise<number | null> {
  const office = await prisma.office.findUnique({ where: { id: officeId } });
  if (!office) return null;

  const byCode = office.code
    ? await prisma.store.findFirst({ where: { code: office.code, isActive: true }, select: { id: true } })
    : null;
  if (byCode) return byCode.id;

  const byName = await prisma.store.findFirst({
    where: { name: { equals: office.name, mode: 'insensitive' }, isActive: true },
    select: { id: true },
  });
  return byName?.id ?? null;
}

export async function recordStoreChange(
  employeeId: number,
  previousStoreId: number | null,
  newStoreId: number | null,
  context: StoreChangeContext,
  client: Prisma.TransactionClient = prisma,
): Promise<void> {
  if (previousStoreId === newStoreId) return;

  const { changeSource, actor, reason } = context;
  await client.activityLog.create({
    data: {
      actorId: actor?.id != null ? String(actor.id) : null,
      actorName: actor?.email ?? changeSource,
      actorRole: actor?.role ?? 'SYSTEM',
      source: changeSource === 'WEBHOOK' ? 'HOPKID_WEBHOOK' : changeSource === 'ADMIN' ? 'ADMIN_PANEL' : 'SYSTEM',
      action: 'EMPLOYEE_STORE_CHANGED',
      entityType: 'Employee',
      entityId: String(employeeId),
      description: `Store assignment changed from ${previousStoreId ?? 'Unassigned'} to ${newStoreId ?? 'Unassigned'}`,
      metadata: JSON.stringify({ employeeId, previousStoreId, newStoreId, changeSource, reason }),
      status: 'SUCCESS',
    },
  });
}

/**
 * The only way an existing employee's record should be updated when the write
 * can touch `storeId`. Locks the row so the recorded previous store is exact,
 * and commits the audit entry together with the change.
 */
export async function updateEmployeeWithStoreAudit<T extends Prisma.EmployeeUpdateArgs>(
  args: Prisma.SelectSubset<T, Prisma.EmployeeUpdateArgs>,
  context: StoreChangeContext,
): Promise<Prisma.EmployeeGetPayload<T>> {
  const employeeId = (args as Prisma.EmployeeUpdateArgs).where.id as number;

  return prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{ storeId: number | null }[]>`
      SELECT "storeId" FROM "Employee" WHERE id = ${employeeId} FOR UPDATE`;
    const updated: any = await tx.employee.update(args as Prisma.EmployeeUpdateArgs);
    await recordStoreChange(employeeId, locked[0]?.storeId ?? null, updated.storeId ?? null, context, tx);
    return updated;
  });
}
