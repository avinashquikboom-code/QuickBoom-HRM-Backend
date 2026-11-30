import { registerDeviceToken } from '../services/deviceTokenService';
import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { prisma } from '../utils/db';
import { signToken, signRefreshToken, signAccessToken, verifyRefreshToken, verifyToken, verifyTokenIgnoreExpiration, UserJWTPayload } from '../utils/jwt';
import { Role } from '@prisma/client';
import { AuthenticatedRequest } from '../middlewares/authMiddleware';
import userSessionService from '../services/userSessionService';
import auditLogService from '../services/auditLogService';
import { logActivity } from '../utils/activityLogger';

export const login = async (req: Request, res: Response): Promise<void> => {
  const { email, mobileNo, mobileNumber, identifier: rawId, password } = req.body;
  const inputIdentifier = mobileNo || mobileNumber || rawId || email;

  if (!inputIdentifier || !password) {
    res.status(400).json({
      success: false,
      message: 'Mobile number/Email/Employee ID and password are required.',
    });
    return;
  }

  try {
    const identifier = String(inputIdentifier).trim();
    console.log('🔐 [LOGIN] Attempt for identifier:', identifier);
    
    // 1. Fetch user with basic relations
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let user: any = null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let employeeRecord: any = null;

    if (identifier.includes('@')) {
      // Login with email
      const userWithEmployee = await prisma.user.findUnique({
        where: { email: identifier.toLowerCase() },
        include: {
          profile: true,
          employee: {
            include: {
              office: true,
            },
          },
        },
      });
      user = userWithEmployee;
      employeeRecord = userWithEmployee?.employee ?? null;
    } else {
      // Login with employee code or mobile number
      const cleanedMobile = identifier.replace(/\D/g, '');
      const employee = await prisma.employee.findFirst({
        where: {
          OR: [
            { employeeCode: identifier.toUpperCase() },
            { employeeCode: identifier },
            { mobileNumber: identifier },
            ...(cleanedMobile ? [{ mobileNumber: cleanedMobile }] : []),
            ...(cleanedMobile.length >= 10 ? [
              { mobileNumber: `+91${cleanedMobile.slice(-10)}` },
              { mobileNumber: `+91 ${cleanedMobile.slice(-10)}` },
              { mobileNumber: `91${cleanedMobile.slice(-10)}` }
            ] : []),
            ...(identifier.length >= 10 ? [{ mobileNumber: { contains: identifier.slice(-10) } }] : [])
          ]
        },
        include: {
          user: {
            include: {
              profile: true,
            },
          },
          office: true,
        },
      });

      if (employee && employee.user) {
        user = employee.user;
        employeeRecord = employee;
      }
    }

    if (!user) {
      console.log('❌ [LOGIN] User not found:', identifier);
      res.status(401).json({
        success: false,
        message: 'Invalid credentials.',
      });
      return;
    }

    // Step: Check employee status before password authentication
    const isEmployeeInactive = employeeRecord?.status && employeeRecord.status.toLowerCase() !== 'active';
    if (isEmployeeInactive || !user.isActive) {
      console.log('❌ [LOGIN] Employee account is inactive:', identifier);
      res.status(403).json({
        success: false,
        message: 'Your employee account is inactive. Please contact your administrator.',
        errorCode: 'ACCOUNT_INACTIVE'
      });
      return;
    }

    // 2. Verify password
    if (/^pos-store-\d+@hopkid\.local$/i.test(user.email ?? "")) {
      res.status(401).json({success:false,message:"Use the dedicated POS store login."});
      return;
    }
    const isPasswordMatch = await bcrypt.compare(password, user.password);
    if (!isPasswordMatch) {
      console.log('❌ [LOGIN] Password mismatch for:', email);
      res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
      });
      return;
    }

    console.log('✅ [LOGIN] Password verified for:', email);

    // 2.2. Enforce that administrative roles can log in via this portal (admin panel)
    const allowedAdminRoles = [Role.SUPER_ADMIN, Role.ADMIN, Role.HR, Role.PLATFORM_ADMIN];
    if (!allowedAdminRoles.includes(user.role)) {
      console.log('❌ [LOGIN] Role not allowed for admin panel:', user.role);
      res.status(403).json({
        success: false,
        message: 'Access denied. Only Super Admin, Admin, and HR can log in to the Admin Panel.',
        errorCode: 'ROLE_MISMATCH'
      });
      return;
    }

    // 2.5. Check office/branch allotment for employees
    if (user.role === Role.EMPLOYEE) {
      if (!employeeRecord || !employeeRecord.officeId) {
        res.status(403).json({
          success: false,
          message: 'Your office or branch has not been allotted yet. Please contact your HR administrator.',
          errorCode: 'OFFICE_NOT_ALLOTTED'
        });
        return;
      }
    }

    // 3. Generate JWT token (7 days expiration)
    const refreshToken = signRefreshToken({
      id: user.id,
      email: user.email,
      role: user.role,
    });

    const ipAddress = req.ip || req.socket.remoteAddress;
    const deviceInfo = req.headers['user-agent'] || 'Unknown Device';
    // Bind the access token to its session so signing out revokes it immediately.
    const session = await userSessionService.createSession(user.id, refreshToken, deviceInfo, ipAddress);
    const token = signAccessToken({
      id: user.id,
      email: user.email,
      role: user.role,
      sid: session.id,
    });

    // Audit Log
    await auditLogService.log({
      userId: user.id,
      employeeId: employeeRecord?.id || undefined,
      branchId: employeeRecord?.storeId || undefined,
      ipAddress: req.ip || undefined,
      deviceInfo: req.headers['user-agent'] || undefined,
      action: 'USER_LOGIN',
    });

    logActivity({
      actorId: user.id,
      actorName: user.profile?.fullName || user.email,
      actorRole: user.role,
      source: ['super_admin', 'platform_admin', 'hr_admin', 'admin'].includes(user.role?.toLowerCase() || '') ? 'ADMIN_PANEL' : 'MOBILE',
      action: ['super_admin', 'platform_admin', 'hr_admin', 'admin'].includes(user.role?.toLowerCase() || '') ? 'LOGIN' : 'MOBILE_LOGIN',
      entityType: 'User',
      entityId: user.id,
      description: `User ${user.email} logged in successfully`,
      ipAddress: req.ip || null,
      userAgent: req.headers['user-agent'] || null,
      status: 'SUCCESS'
    }).catch(() => null);

    console.log('✅ [LOGIN] Token generated for:', email);

    // 4. Update last login metadata (skip FCM token handling for now)
    let updatedProfile = user.profile;
    const loginLocation = 'Mobile App';
    if (user.profile) {
      try {
        updatedProfile = await prisma.profile.update({
          where: { id: user.profile.id },
          data: {
            lastLoginAt: new Date(),
            lastLoginLocation: loginLocation,
          },
        });
      } catch (profileError) {
        console.log('⚠️ [LOGIN] Profile update failed, continuing...');
        // Continue without profile update
      }
    }

    // 5. Structure response
    const profileResponse = updatedProfile
      ? {
          id: updatedProfile.id,
          userId: updatedProfile.userId,
          email: updatedProfile.email,
          fullName: updatedProfile.fullName,
          phone: updatedProfile.phone,
          avatarUrl: updatedProfile.avatarUrl,
          timezone: updatedProfile.timezone,
          timezoneLabel: updatedProfile.timezoneLabel,
          bio: updatedProfile.bio,
          createdAt: updatedProfile.createdAt.toISOString(),
          updatedAt: updatedProfile.updatedAt.toISOString(),
          security: {
            twoFactorEnabled: updatedProfile.twoFactorEnabled,
            twoFactorStatus: updatedProfile.twoFactorStatus,
            lastLoginAt: updatedProfile.lastLoginAt?.toISOString() || null,
            lastLoginLocation: updatedProfile.lastLoginLocation,
            clearanceLevel: updatedProfile.clearanceLevel,
            clearanceLabel: updatedProfile.clearanceLabel,
          },
        }
      : null;

    console.log('✅ [LOGIN] Login successful for:', email);
    
    res.json({
      success: true,
      token,
      refreshToken,
      currentLoginLocation: loginLocation,
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        profile: profileResponse,
      },
    });
  } catch (error: any) {
    console.error('❌ [LOGIN] Error:', error);

    // Handle specific database errors
    if (error.message?.includes('FCMToken') || error.code === 'P2021') {
      console.log('🔧 [LOGIN] FCM Token schema issue detected, using fallback...');
      // Try login without FCM token dependencies
      res.status(500).json({
        success: false,
        message: 'Authentication service temporarily unavailable. Please try again.',
        errorCode: 'TEMPORARY_ERROR'
      });
    } else {
      res.status(500).json({
        success: false,
        message: error.message || 'Internal server error during login.',
        error: error.stack,
        code: error.code
      });
    }
  }
};

export const register = async (req: Request, res: Response): Promise<void> => {
  const { 
    email, 
    password, 
    role, 
    firstName, 
    lastName, 
    departmentId, 
    officeId, 
    designation,
    bankName,
    accountNumber,
    ifscCode,
    accountType,
    branchName
  } = req.body;

  if (!email || !password || !role) {
    res.status(400).json({
      success: false,
      message: 'Email, password, and role are required.',
    });
    return;
  }

  // Validate role string maps to enum
  let dbRole: Role;
  try {
    dbRole = Role[role.toUpperCase() as keyof typeof Role];
    if (!dbRole) {
      throw new Error();
    }
  } catch (e) {
    res.status(400).json({
      success: false,
      message: 'Invalid role value specified.',
    });
    return;
  }

  // Enforce that only HR and EMPLOYEE accounts can be created/registered
  if (dbRole !== Role.HR && dbRole !== Role.EMPLOYEE) {
    res.status(400).json({
      success: false,
      message: 'Only HR and EMPLOYEE roles can be created via this endpoint.',
    });
    return;
  }

  try {
    // 1. Check if email already registered
    const existingUser = await prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
    });

    if (existingUser) {
      res.status(400).json({
        success: false,
        message: 'Account with this email already exists.',
      });
      return;
    }

    // 2. Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // 3. Create user and profile in a transaction
    const emailName = email.split('@')[0];
    const fallbackName = emailName.charAt(0).toUpperCase() + emailName.slice(1);

    // Map clearance default values based on role
    let clearanceLevel = 1;
    let clearanceLabel = 'Level 1 (General)';
    const checkRole = dbRole as Role;
    if (checkRole === Role.SUPER_ADMIN || checkRole === Role.ADMIN) {
      clearanceLevel = 4;
      clearanceLabel = 'Level 4 (Super Admin)';
    } else if (checkRole === Role.HR || checkRole === Role.PLATFORM_ADMIN) {
      clearanceLevel = 3;
      clearanceLabel = 'Level 3 (HR Lead)';
    }

    const newUser = await prisma.user.create({
      data: {
        email: email.trim().toLowerCase(),
        password: hashedPassword,
        role: dbRole,
        profile: {
          create: {
            email: email.trim().toLowerCase(),
            fullName: fallbackName,
            phone: '',
            bio: '',
            clearanceLevel,
            clearanceLabel,
            timezone: 'Asia/Kolkata',
            timezoneLabel: '(GMT+5:30) Mumbai, New Delhi',
            lastLoginLocation: 'Unknown',
          },
        },
      },
      include: {
        profile: true,
      },
    });

    // Create Employee record for EMPLOYEE and HR roles so they appear in employee directory
    if (dbRole === Role.EMPLOYEE || dbRole === Role.HR || dbRole === Role.PLATFORM_ADMIN) {
      try {
        const employeeCode = `EMP${String(newUser.id).padStart(4, '0')}`;
        const employee = await prisma.employee.create({
          data: {
            userId: newUser.id,
            employeeCode,
            firstName: firstName || fallbackName,
            lastName: lastName || '',
            designation: designation || (dbRole === Role.EMPLOYEE ? 'Employee' : 'HR Administrator'),
            status: 'active',
            departmentId: departmentId ? parseInt(departmentId) : null,
            officeId: officeId ? parseInt(officeId) : null,
            bankName: bankName || null,
            accountNumber: accountNumber || null,
            ifscCode: ifscCode || null,
            accountType: accountType || 'Savings',
            branchName: branchName || null,
          },
        });

        // Create leave balance allocation for the new employee
        try {
          const leaveBalanceService = require('../services/leaveBalanceService').default;
          await leaveBalanceService.createOrUpdateLeaveBalance({
            employeeId: employee.id,
            departmentId: departmentId ? parseInt(departmentId) : undefined,
            createdBy: 'Registration System'
          });
          console.log(`✅ Leave balance allocated for new employee ${employee.id}`);
        } catch (leaveError) {
          console.error('Failed to create leave balance for new employee:', leaveError);
          // Non-fatal: employee is still registered even if leave balance creation fails
        }
      } catch (empError) {
        console.error('Failed to create employee record for new user:', empError);
        // Non-fatal: user is still registered even if employee creation fails
      }
    }

    res.status(201).json({
      success: true,
      message: 'User registered successfully!',
      user: {
        id: newUser.id,
        email: newUser.email,
        role: newUser.role,
        createdAt: newUser.createdAt.toISOString(),
      },
    });
  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to register user.',
    });
  }
};

// Register FCM device token for the current user
export const registerFcmToken = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user?.id;
    const { token } = req.body;

    if (!userId || typeof token !== 'string' || !token.trim() || token.length > 4096) {
      return res.status(400).json({ error: 'User ID and FCM token are required' });
    }

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    await registerDeviceToken(userId, token, typeof req.body.platform === 'string' ? req.body.platform : 'unknown', req.body.previousToken);

    res.json({ success: true, message: 'FCM Token registered successfully' });
  } catch (error) {
    console.error('Error registering FCM token', { code: (error as any)?.code });
    res.status(500).json({ error: 'Server error registering FCM token' });
  }
};

// Unregister / deactivate FCM device token for the current user
export const unregisterFcmToken = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user?.id;
    const { token } = req.body;

    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    await prisma.$transaction([
      prisma.fCMToken.updateMany({ where: { userId, ...(token ? { token } : {}) }, data: { isActive: false } }),
      prisma.device.deleteMany({ where: { userId, ...(token ? { fcmToken: token } : {}) } }),
    ]);

    res.json({ success: true, message: 'FCM Token unregistered successfully' });
  } catch (error) {
    console.error('Error unregistering FCM token:', error);
    res.status(500).json({ error: 'Server error unregistering FCM token' });
  }
};

// Helper function for role-specific login
const authenticateRoleLogin = async (req: Request, res: Response, allowedRoles: Role[]): Promise<void> => {
  const { email, password } = req.body;

  if (!email || !password) {
    res.status(400).json({
      success: false,
      message: 'Email and password are required.',
    });
    return;
  }

  try {
    const identifier = email.trim();
    let user;

    if (identifier.includes('@')) {
      user = await prisma.user.findUnique({
        where: { email: identifier.toLowerCase() },
        include: {
          profile: true,
          employee: {
            include: {
              office: true,
              store: true,
            },
          },
        },
      });
    } else {
      const employee = await prisma.employee.findFirst({
        where: {
          OR: [
            { employeeCode: identifier.toUpperCase() },
            { employeeCode: identifier },
            { mobileNumber: identifier },
            { mobileNumber: identifier.replace(/\D/g, '') }
          ]
        },
        include: {
          user: {
            include: {
              profile: true,
              employee: {
                include: {
                  office: true,
                  store: true,
                },
              },
            },
          },
        },
      });
      user = employee?.user;
    }

    if (!user) {
      res.status(401).json({
        success: false,
        message: 'Invalid credentials.',
      });
      return;
    }

    // Role validation
    if (!allowedRoles.includes(user.role)) {
      res.status(403).json({
        success: false,
        message: `Access denied. This login portal is restricted for your role.`,
        errorCode: 'ROLE_MISMATCH'
      });
      return;
    }

    // Check employee status before password verification
    const isEmpInactive = user.employee?.status && user.employee.status.toLowerCase() !== 'active';
    if (isEmpInactive || !user.isActive) {
      res.status(403).json({
        success: false,
        message: 'Your employee account is inactive. Please contact your administrator.',
        errorCode: 'ACCOUNT_INACTIVE'
      });
      return;
    }

    // Verify password
    if (/^pos-store-\d+@hopkid\.local$/i.test(user.email ?? "")) {
      res.status(401).json({success:false,message:"Use the dedicated POS store login."});
      return;
    }
    const isPasswordMatch = await bcrypt.compare(password, user.password);
    if (!isPasswordMatch) {
      res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
      });
      return;
    }

    // Check office/branch allotment for employees
    if (user.role === Role.EMPLOYEE) {
      if (!user.employee || (!user.employee.officeId && !user.employee.storeId)) {
        res.status(403).json({
          success: false,
          message: 'Your office or branch has not been allotted yet. Please contact your HR administrator.',
          errorCode: 'OFFICE_NOT_ALLOTTED'
        });
        return;
      }
    }

    // Generate JWT tokens
    const refreshToken = signRefreshToken({
      id: user.id,
      email: user.email,
      role: user.role,
    });

    const ipAddress = req.ip || req.socket.remoteAddress;
    const deviceInfo = req.headers['user-agent'] || 'Unknown Device';
    // Bind the access token to its session so signing out revokes it immediately.
    const session = await userSessionService.createSession(user.id, refreshToken, deviceInfo, ipAddress);
    const token = signAccessToken({
      id: user.id,
      email: user.email,
      role: user.role,
      sid: session.id,
    });

    // Audit Log
    await auditLogService.log({
      userId: user.id,
      employeeId: user.employee?.id || undefined,
      branchId: user.employee?.officeId || undefined,
      ipAddress,
      deviceInfo,
      action: 'USER_LOGIN',
    });

    // Update last login metadata in user profile if exists
    let updatedProfile = user.profile;
    const loginLocation = 'Local Office'; // Mocked or fetched from request IP
    if (user.profile) {
      updatedProfile = await prisma.profile.update({
        where: { id: user.profile.id },
        data: {
          lastLoginAt: new Date(),
          lastLoginLocation: loginLocation,
        },
      });
    }

    // Structure security field for frontend mapper compatibility
    const profileResponse = updatedProfile
      ? {
          id: updatedProfile.id,
          userId: updatedProfile.userId,
          email: updatedProfile.email,
          fullName: updatedProfile.fullName,
          phone: updatedProfile.phone,
          avatarUrl: updatedProfile.avatarUrl,
          timezone: updatedProfile.timezone,
          timezoneLabel: updatedProfile.timezoneLabel,
          bio: updatedProfile.bio,
          createdAt: updatedProfile.createdAt.toISOString(),
          updatedAt: updatedProfile.updatedAt.toISOString(),
          security: {
            twoFactorEnabled: updatedProfile.twoFactorEnabled,
            twoFactorStatus: updatedProfile.twoFactorStatus,
            lastLoginAt: updatedProfile.lastLoginAt.toISOString(),
            lastLoginLocation: updatedProfile.lastLoginLocation,
            clearanceLevel: updatedProfile.clearanceLevel,
            clearanceLabel: updatedProfile.clearanceLabel,
          },
        }
      : null;

    res.json({
      success: true,
      token,
      refreshToken,
      currentLoginLocation: loginLocation,
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        profile: profileResponse,
      },
    });
  } catch (error: any) {
    console.error('Role-specific login error:', error, error?.code, error?.meta);
    res.status(500).json({
      success: false,
      message: error.message || 'Internal server error during login.',
      error: error.stack,
      code: error.code,
      meta: error.meta
    });
  }
};

// Role-specific login endpoints
export const employeeLogin = async (req: Request, res: Response): Promise<void> => {
  await authenticateRoleLogin(req, res, [Role.EMPLOYEE, Role.STORE_MANAGER, Role.SALESMAN, Role.HELPER]);
};

export const hrLogin = async (req: Request, res: Response): Promise<void> => {
  // HR login endpoint: HR, ADMIN, and SUPER_ADMIN roles are permitted (used by mobile HR/Admin tab)
  await authenticateRoleLogin(req, res, [Role.HR, Role.ADMIN, Role.SUPER_ADMIN]);
};

export const superAdminLogin = async (req: Request, res: Response): Promise<void> => {
  // Super Admin login endpoint: only the SUPER_ADMIN role is permitted
  await authenticateRoleLogin(req, res, [Role.SUPER_ADMIN]);
};

export const refreshToken = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const rToken = req.body.refreshToken;
    const ipAddress = req.ip || req.socket.remoteAddress;
    const deviceInfo = req.headers['user-agent'] || 'Unknown Device';

    if (rToken) {
      // Check if user or linked employee is inactive
      try {
        const payload = verifyRefreshToken(rToken);
        if (payload?.id) {
          const dbUser = await prisma.user.findUnique({
            where: { id: payload.id },
            select: {
              id: true,
              isActive: true,
              role: true,
              employee: { select: { id: true, status: true } },
            },
          });
          const isAdmin = dbUser?.role === 'SUPER_ADMIN' || dbUser?.role === 'ADMIN';
          const isEmployeeInactive = dbUser?.employee?.status && dbUser.employee.status.toLowerCase() !== 'active';
          if (!dbUser || !dbUser.isActive || (!isAdmin && isEmployeeInactive)) {
            await userSessionService.revokeAllSessions(payload.id);
            res.status(403).json({
              success: false,
              message: 'Your employee account is inactive. Please contact your administrator.',
              errorCode: 'ACCOUNT_INACTIVE'
            });
            return;
          }
        }
      } catch {
        // Continue to rotateToken
      }

      const rotationResult = await userSessionService.rotateToken(rToken, deviceInfo, ipAddress);
      if (!rotationResult) {
        res.status(401).json({
          success: false,
          message: 'Invalid or expired refresh token.',
          errorCode: 'INVALID_REFRESH_TOKEN'
        });
        return;
      }
      res.json({
        success: true,
        token: rotationResult.accessToken,
        refreshToken: rotationResult.refreshToken,
        user: {
          id: rotationResult.payload.id,
          email: rotationResult.payload.email,
          role: rotationResult.payload.role,
        },
      });
      return;
    }

    // Fallback: legacy token refresh — read bearer token from Authorization header
    // (authMiddleware is NOT applied to this route, so req.user is not populated)
    const authHeader = req.headers.authorization;
    const bearerToken = authHeader && authHeader.startsWith('Bearer ')
      ? authHeader.slice(7)
      : null;

    if (!bearerToken) {
      res.status(401).json({
        success: false,
        message: 'No token provided. Pass a refreshToken in the body or a Bearer token in Authorization.',
      });
      return;
    }

    let legacyUser: UserJWTPayload;
    try {
      try {
        legacyUser = verifyToken(bearerToken);
      } catch {
        try {
          legacyUser = verifyTokenIgnoreExpiration(bearerToken);
        } catch {
          legacyUser = verifyRefreshToken(bearerToken);
        }
      }

      if (legacyUser.role === "STORE_POS" || legacyUser.isPosStoreSession) throw new Error("POS sessions require store login");
      if (legacyUser.sid !== undefined) {
        const legacySession = await prisma.userSession.findUnique({ where: { id: legacyUser.sid }, select: { userId: true, expiresAt: true } });
        if (!legacySession || legacySession.userId !== legacyUser.id || legacySession.expiresAt <= new Date()) throw new Error('Session has been signed out');
      }
      const userObj = await prisma.user.findUnique({
        where: { id: legacyUser.id },
        include: { employee: { select: { id: true, status: true } } }
      });
      if (/^pos-store-\d+@hopkid\.local$/i.test(userObj?.email ?? '')) throw new Error('POS sessions require store login');
      const isAdmin = userObj?.role === 'SUPER_ADMIN' || userObj?.role === 'ADMIN';
      const isEmployeeInactive = userObj?.employee?.status && userObj.employee.status.toLowerCase() !== 'active';
      if (!userObj || !userObj.isActive || (!isAdmin && isEmployeeInactive)) {
        if (userObj) {
          await userSessionService.revokeAllSessions(userObj.id);
        }
        res.status(403).json({
          success: false,
          message: 'Your employee account is inactive. Please contact your administrator.',
          errorCode: 'ACCOUNT_INACTIVE'
        });
        return;
      }
      legacyUser.role = userObj.role;
    } catch {
      res.status(401).json({
        success: false,
        message: 'Invalid or expired authorization token.',
      });
      return;
    }

    const newRefreshToken = signRefreshToken({
      id: legacyUser.id,
      email: legacyUser.email,
      role: legacyUser.role,
    });
    const legacyRefreshSession = await userSessionService.createSession(legacyUser.id, newRefreshToken, deviceInfo, ipAddress);
    const newToken = signAccessToken({
      id: legacyUser.id,
      email: legacyUser.email,
      role: legacyUser.role,
      sid: legacyRefreshSession.id,
    });

    res.json({
      success: true,
      token: newToken,
      refreshToken: newRefreshToken,
      user: {
        id: legacyUser.id,
        email: legacyUser.email,
        role: legacyUser.role,
      },
    });
  } catch (error) {
    console.error('Token refresh error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to refresh token.',
    });
  }
};

export const logout = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const token = req.body?.refreshToken || (req.headers.authorization && req.headers.authorization.split(' ')[1]);
    if (token) {
      await userSessionService.revokeSession(token);
    }
    if (req.user?.sid !== undefined) {
      await userSessionService.revokeSessionById(req.user.sid, req.user.id);
    }

    if (req.user) {
      const employee = await prisma.employee.findFirst({ where: { userId: req.user.id } });
      await auditLogService.log({
        userId: req.user.id,
        employeeId: employee?.id || undefined,
        branchId: employee?.officeId || undefined,
        ipAddress: req.ip || req.socket.remoteAddress,
        deviceInfo: req.headers['user-agent'] || 'Unknown Device',
        action: 'USER_LOGOUT',
      });

      logActivity({
        actorId: req.user.id,
        actorName: req.user.email,
        actorRole: req.user.role,
        source: ['super_admin', 'platform_admin', 'hr_admin', 'admin'].includes(req.user.role?.toLowerCase() || '') ? 'ADMIN_PANEL' : 'MOBILE',
        action: ['super_admin', 'platform_admin', 'hr_admin', 'admin'].includes(req.user.role?.toLowerCase() || '') ? 'LOGOUT' : 'MOBILE_LOGOUT',
        entityType: 'User',
        entityId: req.user.id,
        description: `User ${req.user.email} logged out`,
        ipAddress: req.ip || null,
        userAgent: req.headers['user-agent'] || null,
        status: 'SUCCESS'
      }).catch(() => null);
    }

    res.json({
      success: true,
      message: 'Logged out successfully.',
    });
  } catch (error) {
    console.error('Logout error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to logout.',
    });
  }
};

export const logoutAll = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    if (req.user) {
      await userSessionService.revokeAllSessions(req.user.id);

      const employee = await prisma.employee.findFirst({ where: { userId: req.user.id } });
      await auditLogService.log({
        userId: req.user.id,
        employeeId: employee?.id || undefined,
        branchId: employee?.officeId || undefined,
        ipAddress: req.ip || req.socket.remoteAddress,
        deviceInfo: req.headers['user-agent'] || 'Unknown Device',
        action: 'USER_LOGOUT_ALL_DEVICES',
      });
    }

    res.json({
      success: true,
      message: 'Logged out from all devices.',
    });
  } catch (error) {
    console.error('Logout all error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to logout from all devices.',
    });
  }
};

