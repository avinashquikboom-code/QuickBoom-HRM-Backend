import { Response } from 'express';
import { AuthenticatedRequest } from '../middlewares/authMiddleware';
import { prisma } from '../utils/db';
import { generateStoreCode } from '../utils/idGenerator';
import { syncStoresAndOffices } from '../utils/employeeSync';
import { defaultPOSCredential, manageStorePOSCredential } from '../pos/storeCredentials';
import { POSError } from '../pos/validation';
import { hopkidFilterService } from '../services/hopkidReport/hopkidFilterService';

/**
 * Ensures all branches from HopKid (Branch/GetBranchSelectList) exist as Store
 * records without creating duplicates, and returns a lowercase-name -> UUID map.
 */
async function syncHopkidBranchesToStores(forceRefresh = false): Promise<Map<string, string>> {
  const nameToUuid = new Map<string, string>();
  try {
    const hopkidBranches = await hopkidFilterService.getBranches(forceRefresh);
    if (!hopkidBranches.length) return nameToUuid;

    const existingStores = await prisma.store.findMany({
      select: { id: true, name: true },
    });
    const existingNames = new Set(existingStores.map((s) => s.name.trim().toLowerCase()));

    let createdAny = false;
    for (const branch of hopkidBranches) {
      const normalizedName = branch.name.trim();
      const key = normalizedName.toLowerCase();
      nameToUuid.set(key, branch.uuid);

      if (!existingNames.has(key)) {
        try {
          await prisma.store.create({
            data: {
              name: normalizedName,
              code: await generateStoreCode(),
              country: 'India',
              isActive: true,
              posCredential: { create: await defaultPOSCredential() },
            },
          });
          existingNames.add(key);
          createdAny = true;
        } catch (createErr: any) {
          if (createErr?.code !== 'P2002') {
            console.warn(`[syncHopkidBranchesToStores] Could not create store for branch "${normalizedName}":`, createErr?.message || createErr);
          }
        }
      }
    }

    if (createdAny) {
      await syncStoresAndOffices().catch((err) =>
        console.error('Failed to sync offices after HopKid branch sync:', err)
      );
      hopkidFilterService.clearCache();
    }
  } catch (err: any) {
    console.warn('[syncHopkidBranchesToStores] HopKid branch sync skipped:', err?.message || err);
  }
  return nameToUuid;
}

async function getScopedStoreId(req: AuthenticatedRequest): Promise<number | null | undefined> {
  const role = String(req.user?.role || '').toUpperCase().replace(/_/g, '');
  if (role !== 'STOREMANAGER') {
    return undefined;
  }
  const employee = await prisma.employee.findFirst({
    where: { userId: req.user?.id },
    select: { storeId: true },
  });
  return employee?.storeId ?? null;
}

export const fetchStores = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const scopedStoreId = await getScopedStoreId(req);
    if (scopedStoreId === null) {
      res.json({
        success: true,
        data: [],
        total: 0,
        totalAll: 0,
        activeCount: 0,
        inactiveCount: 0,
        page: 1,
        limit: 0,
        totalPages: 0,
      });
      return;
    }

    const forceRefresh = req.query.refresh === 'true';
    const hopkidBranchMap = await syncHopkidBranchesToStores(forceRefresh);

    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const statusRaw = typeof req.query.status === 'string' ? req.query.status.trim().toUpperCase() : '';
    const isActiveQuery = typeof req.query.isActive === 'string' ? req.query.isActive.trim().toLowerCase() : '';

    const pageParam = req.query.page !== undefined ? parseInt(String(req.query.page), 10) : NaN;
    const limitParam = req.query.limit !== undefined ? parseInt(String(req.query.limit), 10) : NaN;
    const hasPagination = !isNaN(pageParam) || !isNaN(limitParam);
    const pageNum = hasPagination ? Math.max(1, isNaN(pageParam) ? 1 : pageParam) : undefined;
    const limitNum = hasPagination ? Math.min(500, Math.max(1, isNaN(limitParam) ? 25 : limitParam)) : undefined;
    const skip = pageNum !== undefined && limitNum !== undefined ? (pageNum - 1) * limitNum : undefined;

    const baseWhere: any = {};
    if (scopedStoreId !== undefined) {
      baseWhere.id = scopedStoreId;
    }

    const where: any = { ...baseWhere };
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { code: { contains: search, mode: 'insensitive' } },
        { address: { contains: search, mode: 'insensitive' } },
        { pincode: { contains: search, mode: 'insensitive' } },
      ];
    }

    if (statusRaw === 'ACTIVE' || isActiveQuery === 'true') {
      where.isActive = true;
    } else if (statusRaw === 'INACTIVE' || isActiveQuery === 'false') {
      where.isActive = false;
    }

    const [total, totalAll, activeCount, inactiveCount, stores] = await Promise.all([
      prisma.store.count({ where }),
      prisma.store.count({ where: baseWhere }),
      prisma.store.count({ where: { ...baseWhere, isActive: true } }),
      prisma.store.count({ where: { ...baseWhere, isActive: false } }),
      prisma.store.findMany({
        where,
        include: {
          posCredential: {
            select: {
              posEnabled: true,
              lastLoginAt: true,
              updatedAt: true,
            },
          },
          _count: {
            select: {
              employees: true,
            },
          },
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        ...(skip !== undefined ? { skip } : {}),
        ...(limitNum !== undefined ? { take: limitNum } : {}),
      }),
    ]);

    const enrichedStores = stores.map((store) => ({
      ...store,
      hopkidBranchId: hopkidBranchMap.get(store.name.trim().toLowerCase()) ?? null,
    }));

    res.json({
      success: true,
      data: enrichedStores,
      total,
      totalAll,
      activeCount,
      inactiveCount,
      page: pageNum ?? 1,
      limit: limitNum ?? total,
      totalPages: limitNum ? Math.max(1, Math.ceil(total / limitNum)) : 1,
    });
  } catch (error) {
    console.error('Fetch stores error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch stores.' });
  }
};

export const fetchStoreById = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const { id } = req.params;
    const storeId = parseInt(id as string, 10);

    if (isNaN(storeId)) {
      res.status(400).json({ success: false, message: 'Invalid store ID.' });
      return;
    }

    const scopedStoreId = await getScopedStoreId(req);
    if (scopedStoreId === null || (scopedStoreId !== undefined && scopedStoreId !== storeId)) {
      res.status(403).json({ success: false, message: 'Forbidden. You do not have permissions to view this store.' });
      return;
    }

    const store = await prisma.store.findUnique({
      where: { id: storeId },
      include: {
        posCredential: {
          select: {
            posEnabled: true,
            lastLoginAt: true,
            updatedAt: true,
          },
        },
        _count: {
          select: {
            employees: true,
          },
        },
        employees: {
          where: { status: 'active' },
          select: {
            id: true,
            employeeCode: true,
            firstName: true,
            lastName: true,
            designation: true,
            status: true,
          },
        },
      },
    });

    if (!store) {
      res.status(404).json({ success: false, message: 'Store not found.' });
      return;
    }

    res.json({
      success: true,
      data: store,
    });
  } catch (error) {
    console.error('Fetch store error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch store.' });
  }
};

export const createStore = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const { name, code, address, country, pincode, maxPunchRadiusMeters, latitude, longitude } = req.body;

    if (!name || name.trim() === '') {
      res.status(400).json({ success: false, message: 'Store name is required.' });
      return;
    }

    // Generate store code if not provided
    const storeCode = code ? code.trim() : await generateStoreCode();

    const store = await prisma.store.create({
      data: {
        name: name.trim(),
        code: storeCode,
        posCredential: { create: await defaultPOSCredential() },
        address: address?.trim() || null,
        country: country?.trim() || 'India',
        pincode: pincode?.trim() || null,
        maxPunchRadiusMeters: maxPunchRadiusMeters ? parseFloat(maxPunchRadiusMeters) : 50.0,
        latitude: latitude !== undefined && latitude !== null && latitude !== '' ? parseFloat(latitude as string) : null,
        longitude: longitude !== undefined && longitude !== null && longitude !== '' ? parseFloat(longitude as string) : null,
      },
    });

    await syncStoresAndOffices().catch(err => console.error('Failed to sync offices on createStore:', err));

    res.status(201).json({
      success: true,
      message: 'Store created successfully.',
      data: store,
    });
  } catch (error: any) {
    console.error('Create store error:', error);
    if (error.code === 'P2002') {
      res.status(400).json({ success: false, message: 'Store code already exists.' });
      return;
    }
    res.status(500).json({ success: false, message: 'Failed to create store.' });
  }
};

export const updateStore = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const { id } = req.params;
    const { name, code, address, country, pincode, isActive, maxPunchRadiusMeters, latitude, longitude } = req.body;

    const storeId = parseInt(id as string, 10);
    if (isNaN(storeId)) {
      res.status(400).json({ success: false, message: 'Invalid store ID.' });
      return;
    }

    if (name !== undefined && (!name || String(name).trim() === '')) {
      res.status(400).json({ success: false, message: 'Store name cannot be empty.' });
      return;
    }

    const updateData: any = {};
    if (name !== undefined) updateData.name = String(name).trim();
    if (code !== undefined) updateData.code = code ? String(code).trim() : null;
    if (address !== undefined) updateData.address = address ? String(address).trim() : null;
    if (country !== undefined) updateData.country = country ? String(country).trim() : 'India';
    if (pincode !== undefined) updateData.pincode = pincode ? String(pincode).trim() : null;
    if (isActive !== undefined) updateData.isActive = Boolean(isActive);
    if (maxPunchRadiusMeters !== undefined && maxPunchRadiusMeters !== null && maxPunchRadiusMeters !== '') {
      updateData.maxPunchRadiusMeters = parseFloat(maxPunchRadiusMeters as string);
    }
    if (latitude !== undefined) {
      updateData.latitude = latitude !== null && latitude !== '' ? parseFloat(latitude as string) : null;
    }
    if (longitude !== undefined) {
      updateData.longitude = longitude !== null && longitude !== '' ? parseFloat(longitude as string) : null;
    }

    const store = await prisma.store.update({
      where: { id: storeId },
      data: updateData,
    });

    await syncStoresAndOffices().catch(err => console.error('Failed to sync offices on updateStore:', err));

    res.json({
      success: true,
      message: 'Store updated successfully.',
      data: store,
    });
  } catch (error: any) {
    console.error('Update store error:', error);
    if (error.code === 'P2025') {
      res.status(404).json({ success: false, message: 'Store not found.' });
      return;
    }
    if (error.code === 'P2002') {
      res.status(400).json({ success: false, message: 'Store code already exists.' });
      return;
    }
    res.status(500).json({ success: false, message: 'Failed to update store.' });
  }
};

export const deleteStore = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const { id } = req.params;
    const storeId = parseInt(id as string, 10);

    if (isNaN(storeId)) {
      res.status(400).json({ success: false, message: 'Invalid store ID.' });
      return;
    }

    // Check if store has employees
    const employeeCount = await prisma.employee.count({
      where: { storeId },
    });

    if (employeeCount > 0) {
      res.status(400).json({ 
        success: false, 
        message: 'Cannot delete store with assigned employees. Please reassign or delete employees first.' 
      });
      return;
    }

    const store = await prisma.store.findUnique({
      where: { id: storeId }
    });

    if (store) {
      // Delete matching office
      await prisma.office.deleteMany({
        where: {
          OR: [
            { code: store.code || undefined },
            { name: store.name }
          ]
        }
      }).catch(err => console.error('Failed to delete matching office on deleteStore:', err));
    }

    await prisma.store.delete({
      where: { id: storeId },
    });

    res.json({
      success: true,
      message: 'Store deleted successfully.',
    });
  } catch (error: any) {
    console.error('Delete store error:', error);
    if (error.code === 'P2025') {
      res.status(404).json({ success: false, message: 'Store not found.' });
      return;
    }
    res.status(500).json({ success: false, message: 'Failed to delete store.' });
  }
};

const credentialAction = (mode: 'password' | 'reset' | 'access') => async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const data = await manageStorePOSCredential(req, req.params.id, req.body ?? {}, mode);
    res.json({success:true,message:mode==='reset'?'POS password reset to the initial default. Replace it with a unique password promptly.':'Store POS settings saved successfully.',data});
  } catch(error) {
    res.status(error instanceof POSError?error.status:500).json({success:false,message:error instanceof POSError?error.message:'Unable to save store POS settings.'});
  }
};
export const setStorePOSCredentials = credentialAction('password');
export const resetStorePOSPassword = credentialAction('reset');
export const updateStorePOSAccess = credentialAction('access');
