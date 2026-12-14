import { transitionExpenseReview, notifyExpenseReviewed } from '../../services/expenseNotificationWorkflow';
import { transitionLeaveReview } from '../../services/leaveReviewTransition';
import { Response } from 'express';
import { Role } from '@prisma/client';
import { AuthenticatedRequest } from '../../middlewares/authMiddleware';
import { prisma } from '../../utils/db';
import { syncHopkidEmployees } from '../../utils/employeeSync';
import { findStoreIdForOffice, parseStoreIdInput, recordStoreChange, updateEmployeeWithStoreAudit } from '../../utils/storeAssignment';
import { getWebSocketInstance } from '../../utils/websocketSingleton';
import { notifyEmployee } from '../../utils/hrNotificationHelper';
import { firebaseNotificationService } from '../../services/firebaseNotificationService';
import { pushNotificationService } from '../../services/pushNotificationService';
import securityService from '../../services/securityService';
import { expenseReceiptService } from '../../services/expenseReceiptService';
import leaveBalanceService from '../../services/leaveBalanceService';
import { cancelLeaveRequest } from '../../services/leaveCancellationService';
import userSessionService from '../../services/userSessionService';
import { getIstMonthRange } from '../../utils/commissionHelper';
import {
  isProtectedEmail,
  isProtectedUser,
  PROTECTED_SYSTEM_ACCOUNT_MESSAGES,
  ensureSuperAdminEmployee
} from '../../utils/protectedAccounts';
import payrollService from '../../services/payrollService';

// ==========================================
// HR Dashboard Stats
// ==========================================

export const fetchHRStats = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  console.log('📊 [HR STATS] Fetch request started');
  console.log('📊 [HR STATS] User:', req.user?.email, 'Role:', req.user?.role);
  
  const todayStr = new Date().toISOString().split('T')[0];
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

  console.log('📊 [HR STATS] Date range:', { todayStr, thirtyDaysAgo: thirtyDaysAgo.toISOString() });

  try {
    const [
      totalEmployees,
      activeEmployees,
      presentToday,
      pendingLeaves,
      newHires,
      openTasks,
      departments,
      totalAttendanceToday,
      totalHRAdmins,
      activeSessions,
      totalUsers,
      activeUsers
    ] = await Promise.all([
      prisma.employee.count(),
      prisma.employee.count({ where: { status: 'active' } }),
      prisma.attendance.count({ where: { date: todayStr, status: 'PRESENT' } }),
      prisma.leaveRequest.count({ where: { status: 'PENDING' } }),
      prisma.employee.count({ where: { createdAt: { gte: thirtyDaysAgo } } }),
      prisma.task.count({ where: { status: { in: ['TODO', 'IN_PROGRESS'] } } }),
      prisma.department.count(),
      prisma.attendance.count({ where: { date: todayStr } }),
      prisma.user.count({ where: { role: { in: ['HR', 'PLATFORM_ADMIN', 'ADMIN'] } } }),
      prisma.attendance.count({ where: { date: todayStr } }), // dynamic sessions today
      prisma.user.count(),
      prisma.user.count({ where: { isActive: true } })
    ]);

    console.log('📊 [HR STATS] Database queries completed');
    console.log('📊 [HR STATS] Raw data:', {
      totalEmployees,
      activeEmployees,
      presentToday,
      pendingLeaves,
      newHires,
      openTasks,
      departments,
      totalAttendanceToday,
      totalHRAdmins,
      activeSessions,
      totalUsers,
      activeUsers
    });

    const attendanceRate = totalEmployees > 0
      ? Math.round((presentToday / totalEmployees) * 100)
      : 0;

    const onboardingRate = totalUsers > 0
      ? ((activeUsers / totalUsers) * 100).toFixed(1) + '%'
      : '100%';

    console.log('📊 [HR STATS] Calculated rates:', { attendanceRate, onboardingRate });

    // Compute last 5 months hiring growth dynamically
    const hiringGrowth: any[] = [];
    const now = new Date();
    for (let i = 4; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const startOfMonth = new Date(d.getFullYear(), d.getMonth(), 1);
      const endOfMonth = new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59);
      const monthName = d.toLocaleDateString('en-US', { month: 'short' });

      const hiresCount = await prisma.employee.count({
        where: {
          createdAt: {
            gte: startOfMonth,
            lt: endOfMonth,
          },
        },
      });
      hiringGrowth.push({ name: monthName, hires: hiresCount || 0 });
    }

    // Compute HR distribution dynamically
    const activeHR = await prisma.user.count({
      where: { role: { in: ['HR', 'PLATFORM_ADMIN'] }, isActive: true }
    });
    const inactiveHR = await prisma.user.count({
      where: { role: { in: ['HR', 'PLATFORM_ADMIN'] }, isActive: false }
    });
    const totalHR = activeHR + inactiveHR;

    const hrDistribution = [
      { name: 'Active', value: totalHR > 0 ? Math.round((activeHR / totalHR) * 100) : 100, color: '#3BA38B' },
      { name: 'Inactive', value: totalHR > 0 ? Math.round((inactiveHR / totalHR) * 100) : 0, color: '#64748B' },
      { name: 'Pending', value: 0, color: '#F4B860' }
    ];

    console.log('📊 [HR STATS] Final response data:', {
      totalEmployees,
      activeEmployees,
      presentToday,
      pendingLeaves,
      newHires,
      openTasks,
      departments,
      attendanceRate,
      totalAttendanceToday,
      totalHRAdmins,
      activeSessions: activeSessions || 1,
      onboardingRate,
      hiringGrowth: hiringGrowth.length,
      hrDistribution
    });

    res.json({
      success: true,
      data: {
        totalEmployees,
        activeEmployees,
        presentToday,
        pendingLeaves,
        newHires,
        openTasks,
        departments,
        attendanceRate,
        totalAttendanceToday,
        totalHRAdmins,
        activeSessions: activeSessions || 1, // default positive fallback
        onboardingRate,
        hiringGrowth,
        hrDistribution
      },
    });
    
    console.log('📊 [HR STATS] Response sent successfully');
  } catch (error) {
    console.error('Fetch HR stats error:', error);
    res.status(500).json({ success: false, message: 'Failed to load HR stats.' });
  }
};

// ==========================================
// HR Department Overview
// ==========================================

export const fetchDepartmentOverview = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  console.log('🏢 [DEPARTMENTS] Fetch department overview started');
  console.log('🏢 [DEPARTMENTS] User:', req.user?.email, 'Role:', req.user?.role);
  
  try {
    console.log('🏢 [DEPARTMENTS] Querying departments with employee counts...');
    const departments = await prisma.department.findMany({
      include: {
        _count: { select: { employees: true } },
        employees: {
          select: { status: true },
        },
      },
    });

    console.log('🏢 [DEPARTMENTS] Found departments:', departments.length);
    departments.forEach(dept => {
      console.log(`🏢 [DEPARTMENTS] - ${dept.name}: ${dept._count.employees} employees`);
    });

    const totalEmployees = await prisma.employee.count();
    console.log('🏢 [DEPARTMENTS] Total employees in system:', totalEmployees);

    const mapped = departments.map((dept) => {
      const active = dept.employees.filter((e) => e.status === 'active').length;
      const count = dept._count.employees;
      const result = {
        id: dept.id,
        name: dept.name,
        code: dept.code,
        count,
        active,
        inactive: count - active,
        percentage: totalEmployees > 0 ? Math.round((count / totalEmployees) * 100) : 0,
      };
      console.log(`🏢 [DEPARTMENTS] Mapped ${dept.name}:`, result);
      return result;
    });

    // Employees without a department
    const unassigned = await prisma.employee.count({ where: { departmentId: null } });
    console.log('🏢 [DEPARTMENTS] Unassigned employees:', unassigned);

    console.log('🏢 [DEPARTMENTS] Final response:', { departments: mapped.length, unassigned, totalEmployees });

    res.json({
      success: true,
      departments: mapped,
      unassigned,
      totalEmployees,
    });
    
    console.log('🏢 [DEPARTMENTS] Department overview response sent successfully');
  } catch (error) {
    console.error('Fetch department overview error:', error);
    res.status(500).json({ success: false, message: 'Failed to load department data.' });
  }
};

// ==========================================
// HR Leave Overview
// ==========================================

export const fetchLeaveOverview = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  console.log('📋 [LEAVE OVERVIEW] Fetch leave overview started');
  console.log('📋 [LEAVE OVERVIEW] User:', req.user?.email, 'Role:', req.user?.role);
  
  try {
    console.log('📋 [LEAVE OVERVIEW] Querying leave statistics...');
    const [pending, approved, rejected, total] = await Promise.all([
      prisma.leaveRequest.count({ where: { status: 'PENDING' } }),
      prisma.leaveRequest.count({ where: { status: 'APPROVED' } }),
      prisma.leaveRequest.count({ where: { status: 'REJECTED' } }),
      prisma.leaveRequest.count(),
    ]);

    console.log('📋 [LEAVE OVERVIEW] Leave statistics:', { pending, approved, rejected, total });

    // Type breakdown
    console.log('📋 [LEAVE OVERVIEW] Querying leave type breakdown...');
    const leaveTypes = await prisma.leaveRequest.groupBy({
      by: ['type'],
      _count: { type: true },
      orderBy: { _count: { type: 'desc' } },
    });

    console.log('📋 [LEAVE OVERVIEW] Leave types:', leaveTypes);

    // Recent leave requests
    console.log('📋 [LEAVE OVERVIEW] Querying recent leave requests...');
    const recent = await prisma.leaveRequest.findMany({
      take: 8,
      orderBy: { appliedOn: 'desc' },
      include: {
        employee: {
          select: {
            firstName: true,
            lastName: true,
            designation: true,
            department: { select: { name: true } },
          },
        },
      },
    });

    console.log('📋 [LEAVE OVERVIEW] Found recent leave requests:', recent.length);

    const mappedRecent = recent.map((lr) => {
      const result = {
        id: lr.id,
        employeeName: lr.employee ? `${lr.employee.firstName} ${lr.employee.lastName}` : 'Unknown Employee',
        designation: lr.employee?.designation || 'Employee',
        department: lr.employee?.department?.name || 'General',
        type: lr.type || 'CASUAL',
        fromDate: lr.fromDate ? lr.fromDate.toISOString() : new Date().toISOString(),
        toDate: lr.toDate ? lr.toDate.toISOString() : new Date().toISOString(),
        reason: lr.reason || '',
        status: lr.status || 'PENDING',
        appliedOn: lr.appliedOn ? lr.appliedOn.toISOString() : new Date().toISOString(),
      };
      console.log(`📋 [LEAVE OVERVIEW] Mapped leave request:`, result);
      return result;
    });

    const response = {
      success: true,
      data: {
        pending,
        approved,
        rejected,
        total,
        leaveTypes: leaveTypes.map((lt) => ({ type: lt.type, count: lt._count.type })),
        recent: mappedRecent,
      },
    };

    console.log('📋 [LEAVE OVERVIEW] Final response:', {
      statistics: { pending, approved, rejected, total },
      leaveTypesCount: leaveTypes.length,
      recentRequestsCount: mappedRecent.length
    });

    res.json(response);
    console.log('📋 [LEAVE OVERVIEW] Leave overview response sent successfully');
  } catch (error) {
    console.error('Fetch leave overview error:', error);
    res.status(500).json({ success: false, message: 'Failed to load leave data.' });
  }
};

// ==========================================
// HR Employee List (paginated)
// ==========================================

export const fetchHREmployees = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  console.log('👥 [HR EMPLOYEES] Fetch employee list started');
  
  // Ensure Super Admin user has an active linked Employee record
  await ensureSuperAdminEmployee();

  // Employee data is synchronized via real-time webhooks (EMPLOYEE_CREATED, EMPLOYEE_UPDATED, EMPLOYEE_DELETED)
  console.log('👥 [HR EMPLOYEES] User:', req.user?.email, 'Role:', req.user?.role);
  
  const {
    search = '',
    status = '',
    department = '',
    page = '1',
    limit = '10',
  } = req.query;

  console.log('👥 [HR EMPLOYEES] Query params:', { search, status, department, page, limit });

  const pageInt = parseInt(page as string, 10);
  const limitInt = parseInt(limit as string, 10);
  const skip = (pageInt - 1) * limitInt;

  const where: Record<string, unknown> = {};

  if (search) {
    where.OR = [
      { firstName: { contains: search as string, mode: 'insensitive' } },
      { lastName: { contains: search as string, mode: 'insensitive' } },
      { employeeCode: { contains: search as string, mode: 'insensitive' } },
      { designation: { contains: search as string, mode: 'insensitive' } },
      { user: { email: { contains: search as string, mode: 'insensitive' } } },
      { user: { profile: { fullName: { contains: search as string, mode: 'insensitive' } } } },
    ];
  }

  if (status) {
    where.status = status as string;
  }

  if (department) {
    where.departmentId = parseInt(department as string, 10);
  }

  console.log('👥 [HR EMPLOYEES] Built where clause:', where);

  try {
    console.log('👥 [HR EMPLOYEES] Querying employees with pagination...');
    const [employees, total] = await Promise.all([
      prisma.employee.findMany({
        where,
        skip,
        take: limitInt,
        orderBy: { createdAt: 'desc' },
        include: {
          department: { select: { id: true, name: true } },
          office: { select: { id: true, name: true } },
          store: { select: { id: true, name: true } },
          salaryStructure: true,
          user: {
            select: {
              id: true,
              email: true,
              role: true,
              isActive: true,
              profile: true
            }
          },
          shiftAssignments: {
            where: {
              effectiveTo: null
            },
            orderBy: { effectiveFrom: 'desc' },
            take: 1,
            include: {
              shift: true
            }
          },
          _count: {
            select: {
              leaveRequests: true,
              assignedTasks: true,
              attendances: true,
            },
          },
        },
      }),
      prisma.employee.count({ where }),
    ]);

    console.log('👥 [HR EMPLOYEES] Query results:', { employeesFound: employees.length, totalEmployees: total });

    const mapped = employees.map((emp) => {
      const isSuperAdmin = emp.user?.role === 'SUPER_ADMIN' || emp.user?.email === 'admin@hrm.com';
      const fName = isSuperAdmin ? 'Super Admin' : emp.firstName;
      const lName = isSuperAdmin ? '' : emp.lastName;
      const fullName = isSuperAdmin ? 'Super Admin' : `${emp.firstName} ${emp.lastName || ''}`.trim();
      const desig = isSuperAdmin ? (emp.designation || 'Super Admin') : (emp.designation || 'Employee');

      const result = {
        id: emp.id,
        employeeCode: emp.employeeCode,
        firstName: fName,
        lastName: lName,
        fullName: fullName,
        designation: desig,
        status: emp.status,
        workMode: emp.workModeId,
        shiftType: emp.shiftTypeId,
        workModeId: emp.workModeId,
        shiftTypeId: emp.shiftTypeId,
        shift: emp.shiftAssignments?.[0]?.shift
          ? {
              id: emp.shiftAssignments[0].shift.id.toString(),
              name: emp.shiftAssignments[0].shift.name,
              startTime: emp.shiftAssignments[0].shift.startTime,
              endTime: emp.shiftAssignments[0].shift.endTime,
              color: emp.shiftAssignments[0].shift.color,
            }
          : null,
        department: emp.department || 'Unassigned',
        office: emp.office || 'Remote',
        store: emp.store || null,
        storeId: emp.storeId ?? null,
        officeId: emp.officeId ?? null,
        departmentId: emp.departmentId ?? null,
        email: emp.user?.email || null,
        phone: emp.mobileNumber || emp.user?.profile?.phone || '',
        aadharNumber: emp.user?.profile?.aadharNumber || '',
        pfNumber: emp.user?.profile?.pfNumber || '',
        esicNumber: emp.user?.profile?.esicNumber || '',
        isHandicapped: emp.user?.profile?.isHandicapped || false,
        currentAddress: emp.user?.profile?.currentAddress || '',
        permanentAddress: emp.user?.profile?.permanentAddress || '',
        bankName: emp.bankName || '',
        accountNumber: emp.accountNumber || '',
        ifscCode: emp.ifscCode || '',
        accountType: emp.accountType || 'Savings',
        branchName: emp.branchName || '',
        role: emp.user?.role || '',
        commissionPercentage: emp.commissionPercentage || 0,
        customPunchRadius: emp.customPunchRadius || undefined,
        basicSalary: emp.salaryStructure?.basicSalary || 0,
        grossSalary: emp.salaryStructure?.grossSalary || 0,
        hra: emp.salaryStructure?.hra || 0,
        medicalAllowance: emp.salaryStructure?.medicalAllowance || 0,
        travelAllowance: emp.salaryStructure?.travelAllowance || 0,
        specialAllowance: emp.salaryStructure?.specialAllowance || 0,
        incentive: emp.salaryStructure?.incentive || 0,
        bonus: emp.salaryStructure?.bonus || 0,
        pfEnabled: emp.salaryStructure?.pfEnabled || false,
        employeePfRate: emp.salaryStructure?.employeePfRate || 12.0,
        employerPfRate: emp.salaryStructure?.employerPfRate || 12.0,
        esicEnabled: emp.salaryStructure?.esicEnabled || false,
        employeeEsicRate: emp.salaryStructure?.employeeEsicRate || 0.75,
        employerEsicRate: emp.salaryStructure?.employerEsicRate || 3.25,
        salaryStructure: emp.salaryStructure ? {
          id: emp.salaryStructure.id,
          basicSalary: emp.salaryStructure.basicSalary,
          grossSalary: emp.salaryStructure.grossSalary,
          monthlySalary: emp.salaryStructure.monthlySalary,
          hra: emp.salaryStructure.hra,
          medicalAllowance: emp.salaryStructure.medicalAllowance,
          travelAllowance: emp.salaryStructure.travelAllowance,
          specialAllowance: emp.salaryStructure.specialAllowance,
          incentive: emp.salaryStructure.incentive,
          bonus: emp.salaryStructure.bonus,
          salaryAdvanceLimit: emp.salaryStructure.salaryAdvanceLimit,
          pfEnabled: emp.salaryStructure.pfEnabled,
          employeePfRate: emp.salaryStructure.employeePfRate,
          employerPfRate: emp.salaryStructure.employerPfRate,
          esicEnabled: emp.salaryStructure.esicEnabled,
          employeeEsicRate: emp.salaryStructure.employeeEsicRate,
          employerEsicRate: emp.salaryStructure.employerEsicRate,
        } : null,
        isActive: emp.user?.isActive ?? true,
        leaveCount: emp._count.leaveRequests,
        taskCount: emp._count.assignedTasks,
        attendanceCount: emp._count.attendances,
        joinedAt: emp.createdAt.toISOString(),
        source: emp.source || 'HOPKID',
      };
      return result;
    });

    const response = {
      success: true,
      employees: mapped,
      total,
      page: pageInt,
      limit: limitInt,
      totalPages: Math.ceil(total / limitInt),
    };

    console.log('👥 [HR EMPLOYEES] Final response:', {
      employeesCount: mapped.length,
      total,
      page: pageInt,
      totalPages: Math.ceil(total / limitInt)
    });

    res.json(response);
    console.log('👥 [HR EMPLOYEES] Employee list response sent successfully');
  } catch (error) {
    console.error('Fetch HR employees error:', error);
    res.status(500).json({ success: false, message: 'Failed to load employee list.' });
  }
};

// ==========================================
// HR Attendance Trend (last 7 days)
// ==========================================

export const fetchAttendanceTrend = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const days = 7;
    const dates: string[] = [];
    const weekdayNames: Record<string, string> = {};
    const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

    for (let i = days - 1; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dateStr = d.toISOString().split('T')[0];
      dates.push(dateStr);
      weekdayNames[dateStr] = weekdays[d.getDay()];
    }

    const attendances = await prisma.attendance.groupBy({
      by: ['date', 'status'],
      where: {
        date: { in: dates }
      },
      _count: {
        _all: true
      }
    });

    const results = dates.map(dateStr => {
      const dateRecords = attendances.filter(a => a.date === dateStr);
      const present = dateRecords.find(a => a.status === 'PRESENT')?._count._all || 0;
      const absent = dateRecords.find(a => a.status === 'ABSENT')?._count._all || 0;
      const late = dateRecords.find(a => a.status === 'LATE')?._count._all || 0;
      const onLeave = dateRecords.find(a => a.status === 'LEAVE')?._count._all || 0;

      return {
        date: dateStr,
        day: weekdayNames[dateStr],
        present,
        absent,
        late,
        onLeave
      };
    });

    res.json({ success: true, data: results });
  } catch (error) {
    console.error('Fetch attendance trend error:', error);
    res.status(500).json({ success: false, message: 'Failed to load attendance trend.' });
  }
};

// ==========================================
// HR Recent Activity (tasks + leaves)
// ==========================================

export const fetchHRActivity = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const [recentHrTasks, recentLegacyTasks, recentLeaves] = await Promise.all([
      prisma.hrTask.findMany({
        take: 5,
        orderBy: { createdAt: 'desc' },
      }).catch(() => []),
      prisma.task.findMany({
        take: 5,
        orderBy: { createdAt: 'desc' },
        include: {
          assignedTo: { select: { firstName: true, lastName: true } },
        },
      }).catch(() => []),
      prisma.leaveRequest.findMany({
        take: 5,
        where: { status: 'PENDING' },
        orderBy: { appliedOn: 'desc' },
        include: {
          employee: { select: { firstName: true, lastName: true } },
        },
      }).catch(() => []),
    ]);

    // Bulk resolve employee names for HrTasks
    const assigneeIds = [
      ...new Set(
        recentHrTasks
          .map((t) => t.assignedTo)
          .filter((id): id is string => Boolean(id) && typeof id === 'string')
      ),
    ];
    const empMap = new Map<string, string>();
    if (assigneeIds.length > 0) {
      const numIds = assigneeIds.map(Number).filter((n) => !isNaN(n));
      const employees = await prisma.employee
        .findMany({
          where: {
            OR: [
              { employeeID: { in: assigneeIds } },
              { employeeCode: { in: assigneeIds } },
              ...(numIds.length ? [{ id: { in: numIds } }] : []),
            ],
          },
          select: { id: true, employeeID: true, employeeCode: true, firstName: true, lastName: true },
        })
        .catch(() => []);

      employees.forEach((e) => {
        const name = `${e.firstName ?? ''} ${e.lastName ?? ''}`.trim() || e.employeeCode;
        if (e.employeeID) empMap.set(e.employeeID, name);
        if (e.employeeCode) empMap.set(e.employeeCode, name);
        empMap.set(String(e.id), name);
      });
    }

    const activity = [
      ...recentHrTasks.map((t) => ({
        id: `hrTask-${t.id}`,
        type: 'task' as const,
        title: t.title,
        description: `Assigned to ${(t.assignedTo ? empMap.get(t.assignedTo) : null) ?? t.assignedTo ?? 'Employee'}`,
        status: t.status,
        priority: t.priority,
        date: t.createdAt ? t.createdAt.toISOString() : new Date().toISOString(),
      })),
      ...recentLegacyTasks.map((t) => ({
        id: `task-${t.id}`,
        type: 'task' as const,
        title: t.title,
        description: t.assignedTo ? `Assigned to ${t.assignedTo.firstName ?? ''} ${t.assignedTo.lastName ?? ''}`.trim() : 'Assigned to Employee',
        status: t.status,
        priority: t.priority,
        date: t.createdAt ? t.createdAt.toISOString() : new Date().toISOString(),
      })),
      ...recentLeaves.map((l) => ({
        id: `leave-${l.id}`,
        type: 'leave' as const,
        title: `${l.type || 'CASUAL'} Leave Request`,
        description: l.employee ? `${l.employee.firstName ?? ''} ${l.employee.lastName ?? ''} — ${l.reason || ''}`.trim() : `Employee — ${l.reason || ''}`,
        status: l.status,
        priority: null,
        date: l.appliedOn ? l.appliedOn.toISOString() : new Date().toISOString(),
      })),
    ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 8);

    res.json({ success: true, activity });
  } catch (error) {
    console.error('Fetch HR activity error:', error);
    res.json({ success: true, activity: [] });
  }
};

// ==========================================
// HR Expense Review
// ==========================================

export const fetchHRExpenses = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    // Optional ?status=PENDING|APPROVED|REJECTED|PAID|ALL & ?month=YYYY-MM or ?year & ?startDate/?endDate filter
    const { status, month, year, startDate, endDate } = req.query as { 
      status?: string, 
      month?: string, 
      year?: string,
      startDate?: string,
      endDate?: string
    };
    const whereClause: any = {};
    if (status && status !== 'ALL') {
      whereClause.status = status.toUpperCase();
    }

    if (startDate && endDate) {
      whereClause.date = {
        gte: new Date(startDate),
        lte: new Date(endDate),
      };
    } else if (month && month !== 'ALL') {
      let mNum: number | null = null;
      let yNum: number | null = null;
      if (String(month).includes('-')) {
        const parts = String(month).split('-');
        yNum = parseInt(parts[0], 10);
        mNum = parseInt(parts[1], 10);
      } else if (year) {
        yNum = parseInt(String(year), 10);
        mNum = parseInt(String(month), 10);
      }
      if (yNum && mNum) {
        const monthRange = getIstMonthRange(yNum, mNum);
        whereClause.date = {
          gte: monthRange.monthStart,
          lte: monthRange.monthEnd,
        };
      }
    }

    const expenses = await prisma.expense.findMany({
      where: whereClause,
      orderBy: { submittedOn: 'desc' },
      include: {
        employee: {
          select: {
            firstName: true,
            lastName: true,
            employeeCode: true,
            department: { select: { name: true } },
          },
        },
      },
    });

    const mapped = expenses.map((e) => ({
      id: e.id,
      employeeId: e.employee.employeeCode,
      employeeName: `${e.employee.firstName} ${e.employee.lastName}`,
      department: e.employee.department?.name || 'General',
      category: e.category,
      amount: e.amount,
      description: e.description,
      date: e.date.toISOString(),
      status: e.status,
      submittedOn: e.submittedOn.toISOString(),
      reviewedBy: e.reviewedBy,
      reviewNote: e.reviewNote,
      hasReceipt: e.hasReceipt,
      receiptUrl: e.receiptUrl,
      receiptPdfUrl: e.receiptPdfUrl,  // ← include generated PDF receipt URL
    }));

    res.json({ success: true, expenses: mapped });
  } catch (error) {
    console.error('Fetch HR expenses error:', error);
    res.status(500).json({ success: false, message: 'Failed to load expenses.' });
  }
};

export const approveExpense = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  const { id } = req.params;
  const { reviewerName, reviewNote, status: inputStatus } = req.body;

  const targetStatus = (inputStatus || 'APPROVED').toUpperCase();
  const validStatuses = ['APPROVED', 'REJECTED', 'PAID'];
  if (!validStatuses.includes(targetStatus)) {
    res.status(400).json({
      success: false,
      message: `Invalid status enum. Allowed: ${validStatuses.join(', ')}`,
      errorCode: 'INVALID_STATUS'
    });
    return;
  }

  const expenseId = parseInt(id as string, 10);
  if (isNaN(expenseId)) {
    res.status(400).json({ success: false, message: 'Invalid expense ID' });
    return;
  }

  try {
    const existing = await prisma.expense.findUnique({
      where: { id: expenseId },
      include: { employee: true },
    });

    if (!existing) {
      res.status(404).json({ success: false, message: 'Expense claim not found' });
      return;
    }

    const reviewer = reviewerName || req.user?.email || String(req.user?.id || 'HR');
    const noteText = reviewNote || (targetStatus === 'REJECTED' ? 'Rejected' : 'Approved');

    if (existing.status === targetStatus) {
      res.json({ success: true, message: 'Expense already reviewed.', expense: existing, data: existing, replayed: true });
      return;
    }
    const transition = await transitionExpenseReview(expenseId, existing.status, targetStatus, reviewer, noteText);
    if (!transition.changed) {
      res.status(transition.expense.status === targetStatus ? 200 : 409).json({
        success: transition.expense.status === targetStatus, message: 'Expense was already reviewed. Refresh before retrying.',
        expense: transition.expense, data: transition.expense, replayed: true,
      });
      return;
    }
    const expense = transition.expense;

    let receiptPdfUrl: string | undefined = undefined;

    if (targetStatus === 'APPROVED' || targetStatus === 'PAID') {
      try {
        const fullEmployee = await prisma.employee.findUnique({
          where: { id: expense.employeeId },
          include: { department: true, office: true }
        });

        const receiptResult = await expenseReceiptService.generateExpenseReceipt(
          expense,
          fullEmployee,
          {
            reviewedBy: reviewer,
            reviewNote: noteText,
            reviewedAt: new Date(),
          }
        );

        receiptPdfUrl = receiptResult.relativeUrl;

        await prisma.expense.update({
          where: { id: expenseId },
          data: { receiptPdfUrl: receiptPdfUrl || null }
        });

        expense.receiptPdfUrl = receiptPdfUrl || null;
      } catch (pdfErr) {
        console.error('Failed to generate expense receipt PDF:', pdfErr);
      }
    }

    // Status is committed before notification persistence and provider dispatch.
    const notificationDelivery = await notifyExpenseReviewed(expense);

    res.json({
      success: true,
      notificationDelivery: notificationDelivery || { deliveryStatus: 'UNKNOWN' },
      message: `Expense ${targetStatus.toLowerCase()} successfully.${receiptPdfUrl ? ' Receipt generated.' : ''}`,
      data: {
        ...expense,
        receiptPdfUrl,
      },
      expense: {
        ...expense,
        receiptPdfUrl,
      },
      receiptPdfUrl,
    });
  } catch (error) {
    console.error('Approve expense error:', error);
    res.status(500).json({ success: false, message: 'Failed to approve expense.' });
  }
};

export const rejectExpense = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  const { id } = req.params;
  const { reviewerName, reviewNote } = req.body;

  const expenseId = parseInt(id as string, 10);
  if (isNaN(expenseId)) {
    res.status(400).json({ success: false, message: 'Invalid expense ID' });
    return;
  }

  try {
    const existing = await prisma.expense.findUnique({
      where: { id: expenseId },
      include: { employee: true },
    });

    if (!existing) {
      res.status(404).json({ success: false, message: 'Expense claim not found' });
      return;
    }

    const reviewer = reviewerName || req.user?.email || String(req.user?.id || 'HR');
    const noteText = reviewNote || 'Rejected';

    if (existing.status === 'REJECTED') {
      res.json({ success: true, message: 'Expense already reviewed.', expense: existing, data: existing, replayed: true });
      return;
    }
    const transition = await transitionExpenseReview(expenseId, existing.status, 'REJECTED', reviewer, noteText);
    if (!transition.changed) {
      res.status(transition.expense.status === 'REJECTED' ? 200 : 409).json({
        success: transition.expense.status === 'REJECTED', message: 'Expense was already reviewed. Refresh before retrying.',
        expense: transition.expense, data: transition.expense, replayed: true,
      });
      return;
    }
    const expense = transition.expense;

    // Status is committed before notification persistence and provider dispatch.
    const notificationDelivery = await notifyExpenseReviewed(expense);

    res.json({
      success: true,
      notificationDelivery: notificationDelivery || { deliveryStatus: 'UNKNOWN' },
      message: 'Expense rejected successfully.',
      data: expense,
      expense
    });
  } catch (error) {
    console.error('Reject expense error:', error);
    res.status(500).json({ success: false, message: 'Failed to reject expense.' });
  }
};

// ==========================================
// HR Leave Review
// ==========================================

export const approveLeave = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  const { id } = req.params;
  const { reviewerName, reviewNote } = req.body;

  try {
    // Get leave request details before updating
    const existingLeave = await prisma.leaveRequest.findUnique({
      where: { id: parseInt(id as string, 10) },
      include: {
        employee: {
          include: {
            user: true
          }
        }
      }
    });

    if (!existingLeave) {
      res.status(404).json({ success: false, message: 'Leave request not found.' });
      return;
    }

    if (existingLeave.status === 'APPROVED') {
      res.json({ success: true, message: 'Leave request is already approved.', leave: { id: existingLeave.id, status: existingLeave.status },
        data: { id: String(existingLeave.id), status: existingLeave.status } });
      return;
    }
    if (existingLeave.status === 'CANCELLED') {
      res.status(409).json({ success: false, message: 'Cancelled leave cannot be reviewed.' });
      return;
    }
    const transition = await transitionLeaveReview(
      existingLeave.id, existingLeave.status, 'APPROVED',
      reviewerName || req.user?.email || 'HR', reviewNote || 'Approved',
    );
    if (!transition.changed) {
      res.status(transition.leave.status === 'APPROVED' ? 200 : 409).json({
        success: transition.leave.status === 'APPROVED',
        message: 'Leave review was already processed. Refresh before making another change.',
        leave: { id: transition.leave.id, status: transition.leave.status }, data: { id: String(transition.leave.id), status: transition.leave.status },
      });
      return;
    }
    const leave = transition.leave;

    // Update leave balance used days
    if (existingLeave.status !== 'APPROVED') {
      const days = Math.ceil((existingLeave.toDate.getTime() - existingLeave.fromDate.getTime()) / (1000 * 60 * 60 * 24)) + 1;
      await leaveBalanceService.updateUsedLeave(existingLeave.employeeId, existingLeave.type, days).catch(err => console.error('Update used leave error:', err));
    }

    // Auto update attendance records to LEAVE for approved dates
    try {
      const curr = new Date(existingLeave.fromDate);
      const end = new Date(existingLeave.toDate);
      while (curr <= end) {
        const dateStr = curr.toISOString().split('T')[0];
        const existingAtt = await prisma.attendance.findFirst({
          where: { employeeId: existingLeave.employeeId, date: dateStr }
        });
        if (existingAtt) {
          await prisma.attendance.update({
            where: { id: existingAtt.id },
            data: { status: 'LEAVE', notes: `Approved leave request #${existingLeave.id}` }
          });
        } else {
          await prisma.attendance.create({
            data: {
              employeeId: existingLeave.employeeId,
              officeId: existingLeave.employee.officeId,
              date: dateStr,
              status: 'LEAVE',
              notes: `Approved leave request #${existingLeave.id}`
            }
          });
        }
        curr.setDate(curr.getDate() + 1);
      }
    } catch (attErr) {
      console.error('Failed to sync attendance for approved leave:', attErr);
    }

    // Send notification and FCM push to employee via authoritative helper
    const notificationDelivery = await notifyEmployee({
      targetUserId: leave.employee.userId,
      targetEmployeeId: leave.employee.id,
      title: 'Leave Request Approved',
      body: `Your ${leave.type.toLowerCase()} leave request from ${leave.fromDate.toDateString()} to ${leave.toDate.toDateString()} has been approved by ${reviewerName || 'HR'}.`,
      category: 'LEAVE',
      actionId: leave.id.toString(),
      actionType: 'LEAVE_APPROVED',
    });
    console.log(`✅ Leave request ${leave.id} approved and notification processed for employee ${leave.employee.firstName} ${leave.employee.lastName}`);
    
    // Broadcast real-time leave update to employee
    try {
      await getWebSocketInstance().broadcastLeaveUpdate(leave.employee.id, {
        type: 'leave_approved',
        leaveRequest: {
          id: leave.id.toString(),
          type: leave.type,
          typeLabel: leave.type === 'CASUAL' ? 'Casual Leave' : leave.type === 'SICK' ? 'Sick Leave' : 'Earned Leave',
          fromDate: leave.fromDate.toISOString().split('T')[0],
          toDate: leave.toDate.toISOString().split('T')[0],
          status: 'APPROVED',
          reviewedBy: reviewerName || req.user?.email || 'HR',
          reviewNote: reviewNote || 'Approved',
          days: Math.ceil((leave.toDate.getTime() - leave.fromDate.getTime()) / (1000 * 60 * 60 * 24)) + 1,
        },
        timestamp: new Date().toISOString()
      });
      
      // Also broadcast to all HR users that this leave has been processed
      await getWebSocketInstance().broadcastToRole('HR', {
        type: 'leave_request_processed',
        leaveRequest: {
          id: leave.id.toString(),
          employee: {
            id: leave.employee.id.toString(),
            name: `${leave.employee.firstName} ${leave.employee.lastName}`,
            employeeCode: leave.employee.employeeCode,
          },
          type: leave.type,
          status: 'APPROVED',
          reviewedBy: reviewerName || req.user?.email || 'HR',
          processedAt: new Date().toISOString()
        }
      });
      
      console.log(`✅ Real-time notifications sent for approved leave ${leave.id}`);
    } catch (wsError) {
      console.error('❌ Failed to broadcast leave update:', wsError);
    }

    res.json({ success: true, notificationDelivery: notificationDelivery || { deliveryStatus: 'UNKNOWN' }, message: 'Leave approved.', leave });
  } catch (error) {
    console.error('Approve leave error:', error);
    res.status(500).json({ success: false, message: 'Failed to approve leave.' });
  }
};

export const rejectLeave = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  const { id } = req.params;
  const { reviewerName, reviewNote } = req.body;

  try {
    // Get leave request details before updating
    const existingLeave = await prisma.leaveRequest.findUnique({
      where: { id: parseInt(id as string, 10) },
      include: {
        employee: {
          include: {
            user: true
          }
        }
      }
    });

    if (!existingLeave) {
      res.status(404).json({ success: false, message: 'Leave request not found.' });
      return;
    }

    if (existingLeave.status === 'REJECTED') {
      res.json({ success: true, message: 'Leave request is already rejected.', leave: { id: existingLeave.id, status: existingLeave.status },
        data: { id: String(existingLeave.id), status: existingLeave.status } });
      return;
    }
    if (existingLeave.status === 'CANCELLED') {
      res.status(409).json({ success: false, message: 'Cancelled leave cannot be reviewed.' });
      return;
    }
    const transition = await transitionLeaveReview(
      existingLeave.id, existingLeave.status, 'REJECTED',
      reviewerName || req.user?.email || 'HR', reviewNote || 'Rejected',
    );
    if (!transition.changed) {
      res.status(transition.leave.status === 'REJECTED' ? 200 : 409).json({
        success: transition.leave.status === 'REJECTED',
        message: 'Leave review was already processed. Refresh before making another change.',
        leave: { id: transition.leave.id, status: transition.leave.status }, data: { id: String(transition.leave.id), status: transition.leave.status },
      });
      return;
    }
    const leave = transition.leave;

    if (existingLeave.status === 'APPROVED') {
      const days = Math.ceil((existingLeave.toDate.getTime() - existingLeave.fromDate.getTime()) / (1000 * 60 * 60 * 24)) + 1;
      await leaveBalanceService.updateUsedLeave(existingLeave.employeeId, existingLeave.type, -days).catch(err => console.error('Update used leave error:', err));
    }

    // Send notification and FCM push to employee via authoritative helper
    const notificationDelivery = await notifyEmployee({
      targetUserId: leave.employee.userId,
      targetEmployeeId: leave.employee.id,
      title: 'Leave Request Rejected',
      body: `Your ${leave.type.toLowerCase()} leave request from ${leave.fromDate.toDateString()} to ${leave.toDate.toDateString()} has been rejected by ${reviewerName || 'HR'}.${reviewNote ? ` Reason: ${reviewNote}` : ''}`,
      category: 'LEAVE',
      actionId: leave.id.toString(),
      actionType: 'LEAVE_REJECTED',
    });
    console.log(`❌ Leave request ${leave.id} rejected and notification processed for employee ${leave.employee.firstName} ${leave.employee.lastName}`);
    
    // Broadcast real-time leave update to employee
    try {
      await getWebSocketInstance().broadcastLeaveUpdate(leave.employee.id, {
        type: 'leave_rejected',
        leaveRequest: {
          id: leave.id.toString(),
          type: leave.type,
          typeLabel: leave.type === 'CASUAL' ? 'Casual Leave' : leave.type === 'SICK' ? 'Sick Leave' : 'Earned Leave',
          fromDate: leave.fromDate.toISOString().split('T')[0],
          toDate: leave.toDate.toISOString().split('T')[0],
          status: 'REJECTED',
          reviewedBy: reviewerName || req.user?.email || 'HR',
          reviewNote: reviewNote || 'Rejected',
          days: Math.ceil((leave.toDate.getTime() - leave.fromDate.getTime()) / (1000 * 60 * 60 * 24)) + 1,
        },
        timestamp: new Date().toISOString()
      });
      
      // Also broadcast to all HR users that this leave has been processed
      await getWebSocketInstance().broadcastToRole('HR', {
        type: 'leave_request_processed',
        leaveRequest: {
          id: leave.id.toString(),
          employee: {
            id: leave.employee.id.toString(),
            name: `${leave.employee.firstName} ${leave.employee.lastName}`,
            employeeCode: leave.employee.employeeCode,
          },
          type: leave.type,
          status: 'REJECTED',
          reviewedBy: reviewerName || req.user?.email || 'HR',
          processedAt: new Date().toISOString()
        }
      });
      
      console.log(`✅ Real-time notifications sent for rejected leave ${leave.id}`);
    } catch (wsError) {
      console.error('❌ Failed to broadcast leave update:', wsError);
    }

    res.json({ success: true, notificationDelivery: notificationDelivery || { deliveryStatus: 'UNKNOWN' }, message: 'Leave rejected.', leave });
  } catch (error) {
    console.error('Reject leave error:', error);
    res.status(500).json({ success: false, message: 'Failed to reject leave.' });
  }
};

export const cancelLeaveHr = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { reason } = req.body;
    const leaveId = parseInt(id as string, 10);
    if (isNaN(leaveId)) {
      res.status(400).json({ success: false, message: 'Invalid leave request ID.' });
      return;
    }
    const updatedLeave = await cancelLeaveRequest(leaveId, {
      id: req.user!.id,
      email: req.user?.email,
      role: req.user?.role
    }, reason);
    res.json({
      success: true,
      message: 'Leave request cancelled successfully. Date is now available for attendance.',
      leave: updatedLeave
    });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message || 'Failed to cancel leave.' });
  }
};

// ==========================================
// HR Task Management
// ==========================================

export const fetchHRTasks = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const tasks = await prisma.task.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        assignedTo: { select: { firstName: true, lastName: true, id: true } },
        assignedBy: { select: { email: true } },
      },
    });

    const mapped = tasks.map((t) => ({
      id: t.id,
      title: t.title,
      description: t.description,
      assignedToId: t.assignedToId.toString(),
      assignedToName: `${t.assignedTo.firstName} ${t.assignedTo.lastName}`,
      assignedById: t.assignedById.toString(),
      assignedByName: t.assignedBy.email,
      projectName: t.projectName,
      dueDate: t.dueDate.toISOString(),
      createdAt: t.createdAt.toISOString(),
      status: t.status,
      priority: t.priority,
    }));

    res.json({ success: true, tasks: mapped });
  } catch (error) {
    console.error('Fetch HR tasks error:', error);
    res.status(500).json({ success: false, message: 'Failed to load tasks.' });
  }
};

export const createHRTask = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  const {
    title,
    description,
    assignedToId,
    assignedToName,
    assignedById,
    assignedByName,
    projectName,
    dueDate,
    priority,
  } = req.body;

  if (!title || !assignedToId || !dueDate) {
    res.status(400).json({ success: false, message: 'Title, assignedToId, and dueDate are required.' });
    return;
  }

  if (!req.user || !req.user.id) {
    res.status(401).json({ success: false, message: 'Authentication required.' });
    return;
  }

  const parsedAssignedToId = parseInt(assignedToId, 10);
  if (isNaN(parsedAssignedToId)) {
    res.status(400).json({ success: false, message: 'Invalid assignedToId.' });
    return;
  }

  // Verify the assigned employee exists
  const assignedEmployee = await prisma.employee.findUnique({
    where: { id: parsedAssignedToId },
  });

  if (!assignedEmployee) {
    res.status(404).json({ success: false, message: 'Assigned employee not found.' });
    return;
  }

  try {
    const task = await prisma.task.create({
      data: {
        title,
        description: description || '',
        assignedToId: parsedAssignedToId,
        assignedById: req.user.id,
        projectName: projectName || 'General',
        dueDate: new Date(dueDate),
        priority: (priority || 'MEDIUM').toUpperCase(),
        status: 'TODO',
      },
    });

    res.json({ success: true, message: 'Task created.', task });
  } catch (error) {
    console.error('Create HR task error:', error);
    res.status(500).json({ success: false, message: 'Failed to create task.' });
  }
};

// ==========================================
// HR Payroll Management
// ==========================================

export const fetchHRPayrollStats = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const employeeCount = await prisma.employee.count();
    const activeEmployees = await prisma.employee.count({ where: { status: 'active' } });
    
    // Calculate total monthly payroll from salary structures
    const employees = await prisma.employee.findMany({
      include: { salaryStructure: true },
    });
    
    const totalMonthlyPayroll = employees.reduce((sum, emp) => {
      const salary = emp.salaryStructure?.monthlySalary || 0;
      return sum + salary;
    }, 0);

    const averageSalary = employeeCount > 0 ? totalMonthlyPayroll / employeeCount : 0;

    res.json({
      success: true,
      data: {
        totalEmployees: employeeCount,
        activeEmployees,
        totalMonthlyPayroll,
        averageSalary,
        currency: 'INR',
      },
    });
  } catch (error) {
    console.error('Fetch HR payroll stats error:', error);
    res.status(500).json({ success: false, message: 'Failed to retrieve payroll stats.' });
  }
};

export const fetchHRPayrollRuns = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const offices = await prisma.office.findMany({
      include: {
        _count: { select: { employees: true } },
      },
    });

    const payrollRuns = offices.map((office) => ({
      id: office.id,
      officeName: office.name,
      employeeCount: office._count.employees,
      lastRunDate: new Date(new Date().setDate(new Date().getDate() - 7)).toISOString(),
      status: 'completed',
      totalAmount: office._count.employees * 65000,
    }));

    res.json({
      success: true,
      payrollRuns,
    });
  } catch (error) {
    console.error('Fetch HR payroll runs error:', error);
    res.status(500).json({ success: false, message: 'Failed to retrieve payroll runs.' });
  }
};

// ==========================================
// HR Attendance Correction Management
// ==========================================

export const fetchAttendanceCorrections = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const corrections = await prisma.attendanceCorrection.findMany({
      include: {
        employee: {
          include: {
            user: { select: { email: true } }
          }
        },
        attendance: true
      },
      orderBy: { createdAt: 'desc' }
    });

    const mapped = corrections.map((correction) => ({
      id: correction.id,
      attendanceId: correction.attendanceId,
      employeeId: correction.employeeId,
      employeeName: `${correction.employee.firstName} ${correction.employee.lastName}`,
      employeeEmail: correction.employee.user?.email || 'N/A',
      correctionType: correction.correctionType,
      requestedCheckIn: correction.requestedCheckIn?.toISOString(),
      requestedCheckOut: correction.requestedCheckOut?.toISOString(),
      originalCheckIn: correction.originalCheckIn?.toISOString(),
      originalCheckOut: correction.originalCheckOut?.toISOString(),
      attendanceDate: correction.attendance.date,
      reason: correction.reason,
      status: correction.status,
      requestedBy: correction.requestedBy,
      reviewedBy: correction.reviewedBy,
      reviewedAt: correction.reviewedAt?.toISOString(),
      approvedAt: correction.approvedAt?.toISOString(),
      createdAt: correction.createdAt.toISOString(),
      updatedAt: correction.updatedAt.toISOString()
    }));

    res.json({ success: true, corrections: mapped });
  } catch (error) {
    console.error('Fetch attendance corrections error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch attendance corrections.' });
  }
};

export const approveAttendanceCorrection = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  const { id } = req.params;
  const { reviewerName, reviewNote } = req.body;

  try {
    const correction = await prisma.attendanceCorrection.findUnique({
      where: { id: parseInt(id as string, 10) },
      include: {
        employee: { include: { user: true } },
        attendance: true
      }
    });

    if (!correction) {
      res.status(404).json({ success: false, message: 'Attendance correction request not found.' });
      return;
    }

    if (correction.status !== 'PENDING') {
      res.status(400).json({ success: false, message: 'Correction request has already been processed.' });
      return;
    }

    // Update attendance record with corrected times
    const attendanceUpdateData: any = {};
    if (correction.requestedCheckIn && (correction.correctionType === 'CHECK_IN' || correction.correctionType === 'BOTH')) {
      attendanceUpdateData.checkIn = correction.requestedCheckIn;
    }
    if (correction.requestedCheckOut && (correction.correctionType === 'CHECK_OUT' || correction.correctionType === 'BOTH')) {
      attendanceUpdateData.checkOut = correction.requestedCheckOut;
    }

    // Update attendance record
    await prisma.attendance.update({
      where: { id: correction.attendanceId },
      data: attendanceUpdateData
    });

    // Update correction request
    const updatedCorrection = await prisma.attendanceCorrection.update({
      where: { id: parseInt(id as string, 10) },
      data: {
        status: 'APPROVED',
        reviewedBy: reviewerName || req.user?.email || 'HR',
        reviewedAt: new Date(),
        approvedAt: new Date()
      }
    });

    // Send notification to employee
    await prisma.notification.create({
      data: {
        employeeId: correction.employee.id,
        userId: correction.employee.userId,
        title: 'Attendance Correction Approved',
        body: `Your attendance correction request for ${correction.attendance.date} has been approved.`,
        category: 'ATTENDANCE',
        actionId: correction.id.toString(),
        actionType: 'ATTENDANCE_CORRECTION_APPROVED'
      }
    });

    // Broadcast real-time update
    try {
      await getWebSocketInstance().broadcastNotification(correction.employee.id, {
        title: 'Attendance Correction Approved',
        body: `Your attendance correction for ${correction.attendance.date} has been approved.`,
        type: 'attendance_correction_approved',
        attendanceId: correction.attendanceId,
        status: 'APPROVED'
      });
    } catch (wsError) {
      console.error('❌ Failed to broadcast attendance correction update:', wsError);
    }

    console.log(`✅ Attendance correction ${correction.id} approved and notification sent to employee ${correction.employee.firstName} ${correction.employee.lastName}`);

    res.json({ success: true, message: 'Attendance correction approved.', correction: updatedCorrection });
  } catch (error) {
    console.error('Approve attendance correction error:', error);
    res.status(500).json({ success: false, message: 'Failed to approve attendance correction.' });
  }
};

export const rejectAttendanceCorrection = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  const { id } = req.params;
  const { reviewerName, reviewNote } = req.body;

  try {
    const correction = await prisma.attendanceCorrection.findUnique({
      where: { id: parseInt(id as string, 10) },
      include: {
        employee: { include: { user: true } },
        attendance: true
      }
    });

    if (!correction) {
      res.status(404).json({ success: false, message: 'Attendance correction request not found.' });
      return;
    }

    if (correction.status !== 'PENDING') {
      res.status(400).json({ success: false, message: 'Correction request has already been processed.' });
      return;
    }

    // Update correction request
    const updatedCorrection = await prisma.attendanceCorrection.update({
      where: { id: parseInt(id as string, 10) },
      data: {
        status: 'REJECTED',
        reviewedBy: reviewerName || req.user?.email || 'HR',
        reviewedAt: new Date()
      }
    });

    // Send notification to employee
    await prisma.notification.create({
      data: {
        employeeId: correction.employee.id,
        userId: correction.employee.userId,
        title: 'Attendance Correction Rejected',
        body: `Your attendance correction request for ${correction.attendance.date} has been rejected. ${reviewNote ? `Reason: ${reviewNote}` : ''}`,
        category: 'ATTENDANCE',
        actionId: correction.id.toString(),
        actionType: 'ATTENDANCE_CORRECTION_REJECTED'
      }
    });

    // Broadcast real-time update
    try {
      await getWebSocketInstance().broadcastNotification(correction.employee.id, {
        title: 'Attendance Correction Rejected',
        body: `Your attendance correction for ${correction.attendance.date} has been rejected.`,
        type: 'attendance_correction_rejected',
        attendanceId: correction.attendanceId,
        status: 'REJECTED'
      });
    } catch (wsError) {
      console.error('❌ Failed to broadcast attendance correction update:', wsError);
    }

    console.log(`❌ Attendance correction ${correction.id} rejected and notification sent to employee ${correction.employee.firstName} ${correction.employee.lastName}`);

    res.json({ success: true, message: 'Attendance correction rejected.', correction: updatedCorrection });
  } catch (error) {
    console.error('Reject attendance correction error:', error);
    res.status(500).json({ success: false, message: 'Failed to reject attendance correction.' });
  }
};

// ==========================================
// HR Employee Management
// ==========================================

export const createHREmployee = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  const { 
    email, 
    firstName, 
    lastName, 
    designation, 
    status = 'active', 
    officeId, 
    departmentId,
    phone = '',
    aadharNumber = '',
    pfNumber = '',
    esicNumber = '',
    isHandicapped = false,
    currentAddress = '',
    permanentAddress = '',
    workModeId,
    shiftTypeId,
    shiftId,
    effectiveFrom,
    bankName,
    accountNumber,
    ifscCode,
    accountType,
    branchName,
    storeId,
    customPunchRadius
  } = req.body;

  if (!email || !firstName) {
    res.status(400).json({ success: false, message: 'Email and first name are required.' });
    return;
  }

  try {
    // Duplicate check for phone/mobileNumber
    if (phone) {
      const existingPhone = await prisma.employee.findFirst({
        where: {
          OR: [
            { mobileNumber: phone.trim() },
            { mobileNumber: phone }
          ]
        }
      });
      if (existingPhone) {
        res.status(400).json({ success: false, message: 'Employee with this mobile number already exists.' });
        return;
      }
    }

    // Check if user already exists
    let user = await prisma.user.findUnique({ where: { email } });
    
    if (!user) {
      // Create new user with a hashed secure random password
      const tempPassword = securityService.generateSecureToken(16);
      const hashedPassword = await securityService.hashPassword(tempPassword);
      user = await prisma.user.create({
        data: {
          email,
          password: hashedPassword,
          role: 'EMPLOYEE',
          isActive: true,
        },
      });
    }

    // Check if employee record already exists
    const existingEmployee = await prisma.employee.findUnique({
      where: { userId: user.id },
    });
    
    if (existingEmployee) {
      res.status(400).json({ success: false, message: 'Employee record already exists for this user.' });
      return;
    }

     // Resolve designationId from designation name
    let designationIdVal: number | null = null;
    if (designation) {
      const dbDesignation = await prisma.designation.findFirst({
        where: { name: { equals: designation, mode: 'insensitive' } }
      });
      if (dbDesignation) {
        designationIdVal = dbDesignation.id;
      }
    }

    // Generate employee code - use REPM format for HR roles
    const employeeCode = user.role === 'HR' ? `REPM${String(user.id).padStart(4, '0')}` : `EMP${String(user.id).padStart(4, '0')}`;

    const { randomUUID } = require('crypto');
    const guid = randomUUID().toLowerCase();

    // Update user with employeeID
    await prisma.user.update({
      where: { id: user.id },
      data: { employeeID: guid }
    });

    // Resolve store -> office sync when storeId is provided
    const parsedCreateStoreId = storeId ? parseInt(storeId, 10) : null;
    let createStoreOfficeId: number | null = officeId ? parseInt(officeId, 10) : null;
    if (parsedCreateStoreId) {
      const storeObj = await prisma.store.findUnique({ where: { id: parsedCreateStoreId } });
      if (!storeObj || !storeObj.isActive) {
        res.status(400).json({
          success: false,
          message: 'The selected store location is inactive or does not exist. Please assign an active store.',
        });
        return;
      }
      let storeOffice = await prisma.office.findFirst({
        where: {
          OR: [
            ...(storeObj.code ? [{ code: storeObj.code }] : []),
            { name: { equals: storeObj.name, mode: 'insensitive' } },
          ],
        },
      });
      if (!storeOffice) {
        storeOffice = await prisma.office.create({
          data: {
            name: storeObj.name,
            code: storeObj.code,
            address: storeObj.address || '',
            latitude: storeObj.latitude || 0.0,
            longitude: storeObj.longitude || 0.0,
            maxPunchRadiusMeters: storeObj.maxPunchRadiusMeters || 50.0,
          },
        });
      }
      createStoreOfficeId = storeOffice.id;
    }

    // Create employee record
    const newEmployee = await prisma.employee.create({
      data: {
        userId: user.id,
        employeeID: guid,
        employeeCode,
        firstName: firstName.trim(),
        lastName: (lastName || '').trim(),
        designation: designation || 'Employee',
        designationId: designationIdVal,
        status,
        workModeId: workModeId || 'OFFICE',
        shiftTypeId: shiftTypeId || 'MORNING',
        officeId: createStoreOfficeId,
        departmentId: departmentId ? parseInt(departmentId, 10) : null,
        bankName: bankName || null,
        accountNumber: accountNumber || null,
        ifscCode: ifscCode || null,
        accountType: accountType || 'Savings',
        branchName: branchName || null,
        storeId: parsedCreateStoreId,
        customPunchRadius: customPunchRadius ? parseFloat(customPunchRadius) : null,
        source: 'MANUAL',
      },
      include: {
        office: true,
        store: {
          select: { id: true, name: true },
        },
        user: {
          select: { email: true, isActive: true }
        },
        department: {
          select: { name: true }
        },
      },
    });
    await recordStoreChange(newEmployee.id, null, newEmployee.storeId, { changeSource: 'API', actor: req.user, reason: 'Employee created' });

    // Create profile for the employee with new fields
    await prisma.profile.create({
      data: {
        userId: user.id,
        email,
        fullName: `${firstName} ${lastName || ''}`.trim(),
        phone,
        aadharNumber,
        pfNumber,
        esicNumber,
        isHandicapped,
        currentAddress,
        permanentAddress,
      },
    });

    // Create Shift Assignment
    const parsedShiftId = shiftId ? parseInt(shiftId, 10) : null;
    if (parsedShiftId) {
      await prisma.shiftAssignment.create({
        data: {
          employeeId: newEmployee.id,
          shiftId: parsedShiftId,
          workModeId: workModeId || 'OFFICE',
          shiftTypeId: shiftTypeId || 'MORNING',
          effectiveFrom: effectiveFrom ? new Date(effectiveFrom) : new Date(),
        }
      });
    } else {
      const defaultShift = await prisma.shift.findFirst();
      if (defaultShift) {
        await prisma.shiftAssignment.create({
          data: {
            employeeId: newEmployee.id,
            shiftId: defaultShift.id,
            workModeId: workModeId || 'OFFICE',
            shiftTypeId: shiftTypeId || 'MORNING',
            effectiveFrom: effectiveFrom ? new Date(effectiveFrom) : new Date(),
          }
        });
      }
    }

    // Auto-create initial SalaryStructure for the new employee
    try {
      const basic = req.body.basicSalary !== undefined ? parseFloat(String(req.body.basicSalary)) || 0 : 0;
      const hra = req.body.hra !== undefined ? parseFloat(String(req.body.hra)) || 0 : 0;
      const med = req.body.medicalAllowance !== undefined 
        ? parseFloat(String(req.body.medicalAllowance)) || 0 
        : (req.body.medical !== undefined ? parseFloat(String(req.body.medical)) || 0 : 0);
      const trav = req.body.travelAllowance !== undefined 
        ? parseFloat(String(req.body.travelAllowance)) || 0 
        : (req.body.travel !== undefined ? parseFloat(String(req.body.travel)) || 0 : 0);
      const spec = req.body.specialAllowance !== undefined 
        ? parseFloat(String(req.body.specialAllowance)) || 0 
        : (req.body.special !== undefined ? parseFloat(String(req.body.special)) || 0 : 0);
      const inc = req.body.incentive !== undefined ? parseFloat(String(req.body.incentive)) || 0 : 0;
      const bns = req.body.bonus !== undefined ? parseFloat(String(req.body.bonus)) || 0 : 0;
      const gross = Math.round((basic + hra + med + trav + spec + inc + bns) * 100) / 100;
      const advLimitRaw = req.body.salaryAdvanceLimit ?? req.body.advanceLimit;
      const advLimit =
        advLimitRaw === undefined || advLimitRaw === null || advLimitRaw === ''
          ? 0
          : (Number.isFinite(Number(advLimitRaw)) ? Number(advLimitRaw) : 0);
      const pfEnabled = req.body.pfEnabled === true;
      const employeePfRate = req.body.employeePfRate ? parseFloat(String(req.body.employeePfRate)) || 12.0 : 12.0;
      const employerPfRate = req.body.employerPfRate ? parseFloat(String(req.body.employerPfRate)) || 12.0 : 12.0;
      const esicEnabled = req.body.esicEnabled === true;
      const employeeEsicRate = req.body.employeeEsicRate ? parseFloat(String(req.body.employeeEsicRate)) || 0.75 : 0.75;
      const employerEsicRate = req.body.employerEsicRate ? parseFloat(String(req.body.employerEsicRate)) || 3.25 : 3.25;

      await prisma.salaryStructure.upsert({
        where: { employeeId: newEmployee.id },
        update: {
          basicSalary: basic,
          hra,
          medicalAllowance: med,
          travelAllowance: trav,
          specialAllowance: spec,
          incentive: inc,
          bonus: bns,
          monthlySalary: gross,
          grossSalary: gross,
          salaryAdvanceLimit: advLimit,
          pfEnabled,
          employeePfRate,
          employerPfRate,
          esicEnabled,
          employeeEsicRate,
          employerEsicRate,
          updatedAt: new Date(),
        },
        create: {
          employeeId: newEmployee.id,
          basicSalary: basic,
          hra,
          medicalAllowance: med,
          travelAllowance: trav,
          specialAllowance: spec,
          incentive: inc,
          bonus: bns,
          monthlySalary: gross,
          grossSalary: gross,
          salaryAdvanceLimit: advLimit,
          pfEnabled,
          employeePfRate,
          employerPfRate,
          esicEnabled,
          employeeEsicRate,
          employerEsicRate,
        }
      });

      // Sync wallet advanceLimit
      try {
        await prisma.wallet.upsert({
          where: { employeeId: newEmployee.id },
          update: { advanceLimit: advLimit },
          create: {
            employeeId: newEmployee.id,
            advanceLimit: advLimit,
            availableBalance: 0,
            pendingClaims: 0,
            cardNumber: `HK-${newEmployee.employeeCode}-${(newEmployee.mobileNumber || '').slice(-4) || '0000'}`,
          },
        });
      } catch (wErr) {
        console.warn('Wallet advanceLimit sync warning on create:', wErr);
      }

      // Re-calculate and update current month payslip if exists
      try {
        const now = new Date();
        const istTime = now.getTime() + 5.5 * 60 * 60 * 1000;
        const istDate = new Date(istTime);
        const curMonth = istDate.getUTCMonth() + 1;
        const curYear = istDate.getUTCFullYear();

        const existingSlip = await prisma.payslip.findUnique({
          where: {
            employeeId_month_year: {
              employeeId: newEmployee.id,
              month: curMonth,
              year: curYear,
            },
          },
        });
        if (existingSlip) {
          const calc = await payrollService.calculatePayroll(newEmployee.id, curMonth, curYear);
          await payrollService.savePayslip(calc);
          console.log(`[createHREmployee] Re-calculated payslip for employee #${newEmployee.id} (${curMonth}/${curYear})`);
        }
      } catch (slipSyncErr) {
        console.warn(`[createHREmployee] Failed to sync current month payslip for emp #${newEmployee.id}:`, slipSyncErr);
      }
    } catch (sErr) {
      console.warn('[CREATE_EMPLOYEE] SalaryStructure creation warning (non-fatal):', sErr);
    }

    res.status(201).json({
      success: true,
      message: 'Employee created successfully.',
      employee: {
        id: newEmployee.id,
        employeeCode: newEmployee.employeeCode,
        firstName: newEmployee.firstName,
        lastName: newEmployee.lastName,
        fullName: `${newEmployee.firstName} ${newEmployee.lastName || ''}`.trim(),
        designation: newEmployee.designation,
        status: newEmployee.status,
        workMode: newEmployee.workModeId,
        shiftType: newEmployee.shiftTypeId,
        workModeId: newEmployee.workModeId,
        shiftTypeId: newEmployee.shiftTypeId,
        email: newEmployee.user?.email || '',
        phone,
        aadharNumber,
        pfNumber,
        esicNumber,
        isHandicapped,
        currentAddress,
        permanentAddress,
        department: newEmployee.department?.name || 'Unassigned',
        office: newEmployee.office?.name || 'Remote',
        storeId: newEmployee.storeId ?? null,
        store: newEmployee.store
          ? { id: newEmployee.store.id, name: newEmployee.store.name }
          : null,
        createdAt: newEmployee.createdAt,
      },
    });
  } catch (error) {
    console.error('Create HR employee error:', error);
    res.status(500).json({ success: false, message: 'Failed to create employee.' });
  }
};

export const updateHREmployee = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  const { id } = req.params;
  const { 
    firstName, 
    lastName, 
    designation, 
    status, 
    officeId, 
    departmentId,
    phone,
    aadharNumber,
    pfNumber,
    esicNumber,
    isHandicapped,
    currentAddress,
    permanentAddress,
    workModeId,
    shiftTypeId,
    shiftId,
    effectiveFrom,
    password,
    bankName,
    accountNumber,
    ifscCode,
    accountType,
    branchName,
    storeId,
    customPunchRadius
  } = req.body;

  if (!id) {
    res.status(400).json({ success: false, message: 'Employee ID is required.' });
    return;
  }

  if (password !== undefined && password !== null && String(password).trim() !== '' && String(password).trim().length < 6) {
    res.status(400).json({ success: false, message: 'Password must be at least 6 characters long.' });
    return;
  }

  try {
    const employeeId = parseInt(id as string, 10);

    const current = await prisma.employee.findUnique({
      where: { id: employeeId },
      select: { storeId: true, officeId: true },
    });
    if (!current) {
      res.status(404).json({ success: false, message: 'Employee not found.' });
      return;
    }

    // Missing storeId preserves the assignment; null/'' is an explicit unassign.
    let parsedStoreId = parseStoreIdInput(storeId);
    if (parsedStoreId === 'invalid') {
      res.status(400).json({ success: false, message: 'Invalid store ID.' });
      return;
    }
    // An office change made without a storeId moves the employee to that office's store.
    if (parsedStoreId === undefined && officeId && Number(officeId) !== current.officeId) {
      parsedStoreId = (await findStoreIdForOffice(Number(officeId))) ?? undefined;
    }
    let storeOfficeId: number | null | undefined;
    if (parsedStoreId === null && current.storeId !== null) storeOfficeId = null;
    if (parsedStoreId) {
      const storeObj = await prisma.store.findUnique({ where: { id: parsedStoreId } });
      // Re-saving the current store stays allowed even if it was deactivated since.
      if (!storeObj || (!storeObj.isActive && parsedStoreId !== current.storeId)) {
        res.status(400).json({
          success: false,
          message: 'The selected store location is inactive or does not exist. Please assign an active store.',
        });
        return;
      }

      // Keep the attendance office in sync with the assigned store, matching the
      // admin employee update flow and syncStoresAndOffices().
      let storeOffice = await prisma.office.findFirst({
        where: {
          OR: [
            ...(storeObj.code ? [{ code: storeObj.code }] : []),
            { name: { equals: storeObj.name, mode: 'insensitive' } },
          ],
        },
      });
      if (!storeOffice) {
        storeOffice = await prisma.office.create({
          data: {
            name: storeObj.name,
            code: storeObj.code,
            address: storeObj.address || '',
            latitude: storeObj.latitude || 0.0,
            longitude: storeObj.longitude || 0.0,
            maxPunchRadiusMeters: storeObj.maxPunchRadiusMeters || 50.0,
          },
        });
      } else {
        await prisma.office.update({
          where: { id: storeOffice.id },
          data: {
            latitude: storeObj.latitude || 0.0,
            longitude: storeObj.longitude || 0.0,
            maxPunchRadiusMeters: storeObj.maxPunchRadiusMeters || 50.0,
            address: storeObj.address || '',
          },
        });
      }
      storeOfficeId = storeOffice.id;
    }

    // Manage Shift & Work Mode Assignment History
    const activeAssignment = await prisma.shiftAssignment.findFirst({
      where: { employeeId: employeeId, effectiveTo: null },
      orderBy: { effectiveFrom: 'desc' }
    });

    const parsedShiftId = shiftId ? parseInt(shiftId, 10) : undefined;
    const finalShiftId = parsedShiftId !== undefined ? parsedShiftId : (activeAssignment?.shiftId || null);
    const finalWorkModeId = workModeId !== undefined ? workModeId : (activeAssignment?.workModeId || 'OFFICE');
    const finalShiftTypeId = shiftTypeId !== undefined ? shiftTypeId : (activeAssignment?.shiftTypeId || 'MORNING');

    const hasChanges = !activeAssignment || 
      activeAssignment.shiftId !== finalShiftId || 
      activeAssignment.workModeId !== finalWorkModeId || 
      activeAssignment.shiftTypeId !== finalShiftTypeId;

    if (hasChanges) {
      const assignmentEffectiveFrom = effectiveFrom ? new Date(effectiveFrom) : new Date();
      if (activeAssignment) {
        await prisma.shiftAssignment.update({
          where: { id: activeAssignment.id },
          data: { effectiveTo: assignmentEffectiveFrom }
        });
      }

      if (finalShiftId) {
        await prisma.shiftAssignment.create({
          data: {
            employeeId: employeeId,
            shiftId: finalShiftId,
            workModeId: finalWorkModeId,
            shiftTypeId: finalShiftTypeId,
            effectiveFrom: assignmentEffectiveFrom,
          }
        });
      }
    }
    
    // Resolve designationId from designation name
    let designationIdVal: number | null = null;
    if (designation) {
      const dbDesignation = await prisma.designation.findFirst({
        where: { name: { equals: designation, mode: 'insensitive' } }
      });
      if (dbDesignation) {
        designationIdVal = dbDesignation.id;
      }
    }
    
    const { 
      basicSalary, 
      grossSalary, 
      hra, 
      medicalAllowance, 
      travelAllowance, 
      specialAllowance, 
      incentive, 
      bonus, 
      pfEnabled, 
      employeePfRate, 
      employerPfRate, 
      esicEnabled, 
      employeeEsicRate, 
      employerEsicRate, 
      role, 
      commissionPercentage 
    } = req.body;

    const updatedEmployee = await updateEmployeeWithStoreAudit({
      where: { id: employeeId },
      data: {
        firstName: firstName?.trim(),
        lastName: lastName?.trim(),
        designation,
        designationId: designationIdVal,
        status,
        workModeId: finalWorkModeId,
        shiftTypeId: finalShiftTypeId,
        ...(storeOfficeId !== undefined
          ? { officeId: storeOfficeId }
          : officeId !== undefined && { officeId: officeId ? parseInt(officeId, 10) : null }),
        ...(departmentId !== undefined && { departmentId: departmentId ? parseInt(departmentId, 10) : null }),
        ...(phone !== undefined && { mobileNumber: phone ? phone.trim() : null }),
        ...(commissionPercentage !== undefined && { commissionPercentage: commissionPercentage ? parseFloat(commissionPercentage) : null }),
        ...(bankName !== undefined && { bankName: bankName || null }),
        ...(accountNumber !== undefined && { accountNumber: accountNumber || null }),
        ...(ifscCode !== undefined && { ifscCode: ifscCode || null }),
        ...(accountType !== undefined && { accountType: accountType || 'Savings' }),
        ...(branchName !== undefined && { branchName: branchName || null }),
        ...(parsedStoreId !== undefined && { storeId: parsedStoreId }),
        ...(customPunchRadius !== undefined && { customPunchRadius: customPunchRadius ? parseFloat(customPunchRadius) : null }),
      },
      include: {
        office: true,
        store: {
          select: { id: true, name: true },
        },
        user: {
          select: { email: true, isActive: true, role: true }
        },
        department: {
          select: { name: true }
        },
      },
    }, { changeSource: 'API', actor: req.user, reason: 'HR employee update' });

    // Check protected account deactivation attempt
    const targetEmpEmail = updatedEmployee.user?.email || (updatedEmployee as any).email;
    if (isProtectedEmail(targetEmpEmail)) {
      if (status && status.toLowerCase() !== 'active') {
        res.status(403).json({
          success: false,
          message: PROTECTED_SYSTEM_ACCOUNT_MESSAGES.CANNOT_DEACTIVATE,
        });
        return;
      }
    }

    // Upsert Salary Structure if salary values are provided
    const ssData = req.body.salaryStructure || {};
    const hasSalaryUpdate = 
      basicSalary !== undefined || 
      grossSalary !== undefined || 
      hra !== undefined || 
      medicalAllowance !== undefined || 
      travelAllowance !== undefined || 
      specialAllowance !== undefined || 
      incentive !== undefined || 
      bonus !== undefined || 
      pfEnabled !== undefined || 
      esicEnabled !== undefined || 
      req.body.salaryStructure !== undefined;

    if (hasSalaryUpdate) {
      try {
        const currentSS = await prisma.salaryStructure.findUnique({
          where: { employeeId: employeeId }
        });

        const parsedBasic = basicSalary !== undefined ? (parseFloat(basicSalary) || 0) : (ssData.basicSalary !== undefined ? (parseFloat(ssData.basicSalary) || 0) : (currentSS?.basicSalary ?? 0));
        const parsedHra = hra !== undefined ? (parseFloat(hra) || 0) : (ssData.hra !== undefined ? (parseFloat(ssData.hra) || 0) : (currentSS?.hra ?? 0));
        const parsedMedical = medicalAllowance !== undefined ? (parseFloat(medicalAllowance) || 0) : (ssData.medicalAllowance !== undefined ? (parseFloat(ssData.medicalAllowance) || 0) : (currentSS?.medicalAllowance ?? 0));
        const parsedTravel = travelAllowance !== undefined ? (parseFloat(travelAllowance) || 0) : (ssData.travelAllowance !== undefined ? (parseFloat(ssData.travelAllowance) || 0) : (currentSS?.travelAllowance ?? 0));
        const parsedSpecial = specialAllowance !== undefined ? (parseFloat(specialAllowance) || 0) : (ssData.specialAllowance !== undefined ? (parseFloat(ssData.specialAllowance) || 0) : (currentSS?.specialAllowance ?? 0));
        const parsedIncentive = incentive !== undefined ? (parseFloat(incentive) || 0) : (ssData.incentive !== undefined ? (parseFloat(ssData.incentive) || 0) : (currentSS?.incentive ?? 0));
        const parsedBonus = bonus !== undefined ? (parseFloat(bonus) || 0) : (ssData.bonus !== undefined ? (parseFloat(ssData.bonus) || 0) : (currentSS?.bonus ?? 0));

        const calculatedGross = Number((parsedBasic + parsedHra + parsedMedical + parsedTravel + parsedSpecial + parsedIncentive + parsedBonus).toFixed(2));
        const parsedGross = grossSalary !== undefined ? (parseFloat(grossSalary) || calculatedGross) : (ssData.grossSalary !== undefined ? (parseFloat(ssData.grossSalary) || calculatedGross) : (calculatedGross || currentSS?.grossSalary || 0));

        const resolvedPfEnabled = pfEnabled !== undefined ? Boolean(pfEnabled) : (ssData.pfEnabled !== undefined ? Boolean(ssData.pfEnabled) : (currentSS?.pfEnabled ?? false));
        const resolvedEmployeePfRate = employeePfRate !== undefined ? (parseFloat(employeePfRate) || 0) : (ssData.employeePfRate !== undefined ? (parseFloat(ssData.employeePfRate) || 0) : (currentSS?.employeePfRate ?? 12.0));
        const resolvedEmployerPfRate = employerPfRate !== undefined ? (parseFloat(employerPfRate) || 0) : (ssData.employerPfRate !== undefined ? (parseFloat(ssData.employerPfRate) || 0) : (currentSS?.employerPfRate ?? 12.0));

        const resolvedEsicEnabled = esicEnabled !== undefined ? Boolean(esicEnabled) : (ssData.esicEnabled !== undefined ? Boolean(ssData.esicEnabled) : (currentSS?.esicEnabled ?? false));
        const resolvedEmployeeEsicRate = employeeEsicRate !== undefined ? (parseFloat(employeeEsicRate) || 0) : (ssData.employeeEsicRate !== undefined ? (parseFloat(ssData.employeeEsicRate) || 0) : (currentSS?.employeeEsicRate ?? 0.75));
        const resolvedEmployerEsicRate = employerEsicRate !== undefined ? (parseFloat(employerEsicRate) || 0) : (ssData.employerEsicRate !== undefined ? (parseFloat(ssData.employerEsicRate) || 0) : (currentSS?.employerEsicRate ?? 3.25));

        await prisma.salaryStructure.upsert({
          where: { employeeId: employeeId },
          update: {
            basicSalary: parsedBasic,
            grossSalary: parsedGross,
            hra: parsedHra,
            medicalAllowance: parsedMedical,
            travelAllowance: parsedTravel,
            specialAllowance: parsedSpecial,
            incentive: parsedIncentive,
            bonus: parsedBonus,
            monthlySalary: parsedGross || parsedBasic,
            pfEnabled: resolvedPfEnabled,
            employeePfRate: resolvedEmployeePfRate,
            employerPfRate: resolvedEmployerPfRate,
            esicEnabled: resolvedEsicEnabled,
            employeeEsicRate: resolvedEmployeeEsicRate,
            employerEsicRate: resolvedEmployerEsicRate,
          },
          create: {
            employeeId: employeeId,
            basicSalary: parsedBasic,
            grossSalary: parsedGross,
            hra: parsedHra,
            medicalAllowance: parsedMedical,
            travelAllowance: parsedTravel,
            specialAllowance: parsedSpecial,
            incentive: parsedIncentive,
            bonus: parsedBonus,
            monthlySalary: parsedGross || parsedBasic,
            pfEnabled: resolvedPfEnabled,
            employeePfRate: resolvedEmployeePfRate,
            employerPfRate: resolvedEmployerPfRate,
            esicEnabled: resolvedEsicEnabled,
            employeeEsicRate: resolvedEmployeeEsicRate,
            employerEsicRate: resolvedEmployerEsicRate,
          }
        });

        // Re-sync current month's payslip if one exists
        try {
          const now = new Date();
          const curMonth = now.getMonth() + 1;
          const curYear = now.getFullYear();
          const existingSlip = await prisma.payslip.findUnique({
            where: {
              employeeId_month_year: {
                employeeId,
                month: curMonth,
                year: curYear,
              },
            },
          });
          if (existingSlip) {
            const calc = await payrollService.calculatePayroll(employeeId, curMonth, curYear);
            await payrollService.savePayslip(calc);
            console.log(`[updateHREmployee] Re-calculated payslip for employee #${employeeId} (${curMonth}/${curYear})`);
          }
        } catch (slipSyncErr) {
          console.warn(`[updateHREmployee] Failed to sync current month payslip for emp #${employeeId}:`, slipSyncErr);
        }
      } catch (ssErr) {
        console.error('Failed to update salary structure in updateHREmployee:', ssErr);
      }
    }

    // Update profile & user with new fields
    if (updatedEmployee.userId) {
      const profileUpdateData: any = {
        fullName: `${firstName || updatedEmployee.firstName} ${lastName || updatedEmployee.lastName || ''}`.trim(),
      };
      
      if (phone !== undefined) profileUpdateData.phone = phone;
      if (aadharNumber !== undefined) profileUpdateData.aadharNumber = aadharNumber;
      if (pfNumber !== undefined) profileUpdateData.pfNumber = pfNumber;
      if (esicNumber !== undefined) profileUpdateData.esicNumber = esicNumber;
      if (isHandicapped !== undefined) profileUpdateData.isHandicapped = isHandicapped;
      if (currentAddress !== undefined) profileUpdateData.currentAddress = currentAddress;
      if (permanentAddress !== undefined) profileUpdateData.permanentAddress = permanentAddress;

      await prisma.profile.update({
        where: { userId: updatedEmployee.userId },
        data: profileUpdateData,
      });

      const userUpdateData: any = {};

      if (status !== undefined) {
        const isStatusActive = status.toLowerCase() === 'active';
        userUpdateData.isActive = isStatusActive;
        if (!isStatusActive) {
          await userSessionService.revokeAllSessions(updatedEmployee.userId);
        }
      }

      if (role !== undefined && role !== null && String(role).trim() !== '') {
        const validRoles = ['SUPER_ADMIN', 'HR', 'STORE_MANAGER', 'SALESMAN', 'HELPER', 'EMPLOYEE'];
        if (validRoles.includes(String(role).toUpperCase())) {
          // Do not allow changing role of protected system accounts
          if (!isProtectedEmail(targetEmpEmail)) {
            userUpdateData.role = String(role).toUpperCase() as Role;
          }
        }
      }

      if (password !== undefined && password !== null && String(password).trim() !== '') {
        if (isProtectedEmail(targetEmpEmail)) {
          // 1. Cannot change own password
          if (req.user?.id === updatedEmployee.userId || (req.user?.email && req.user.email.toLowerCase() === targetEmpEmail.toLowerCase())) {
            res.status(403).json({
              success: false,
              message: PROTECTED_SYSTEM_ACCOUNT_MESSAGES.CANNOT_CHANGE_OWN_PASSWORD,
            });
            return;
          }

          // 2. Must be authorized HR
          const callerRole = String(req.user?.role || '').toUpperCase();
          const isAuthorizedHR = callerRole === 'HR' || callerRole === 'PLATFORM_ADMIN' || callerRole === 'SUPER_ADMIN';
          if (!isAuthorizedHR) {
            res.status(403).json({
              success: false,
              message: PROTECTED_SYSTEM_ACCOUNT_MESSAGES.HR_ONLY_PASSWORD_MANAGEMENT,
            });
            return;
          }
        }

        userUpdateData.password = await securityService.hashPassword(password.trim());
      }

      if (Object.keys(userUpdateData).length > 0) {
        await prisma.user.update({
          where: { id: updatedEmployee.userId },
          data: userUpdateData,
        });
      }
    }

    res.json({
      success: true,
      message: 'Employee updated successfully.',
      employee: {
        id: updatedEmployee.id,
        employeeCode: updatedEmployee.employeeCode,
        firstName: updatedEmployee.firstName,
        lastName: updatedEmployee.lastName,
        fullName: `${updatedEmployee.firstName} ${updatedEmployee.lastName || ''}`.trim(),
        designation: updatedEmployee.designation,
        status: updatedEmployee.status,
        workMode: updatedEmployee.workModeId,
        shiftType: updatedEmployee.shiftTypeId,
        workModeId: updatedEmployee.workModeId,
        shiftTypeId: updatedEmployee.shiftTypeId,
        email: updatedEmployee.user?.email || '',
        phone,
        aadharNumber,
        pfNumber,
        esicNumber,
        isHandicapped,
        currentAddress,
        permanentAddress,
        department: updatedEmployee.department?.name || 'Unassigned',
        office: updatedEmployee.office?.name || 'Remote',
        storeId: updatedEmployee.storeId ?? null,
        store: updatedEmployee.store
          ? { id: updatedEmployee.store.id, name: updatedEmployee.store.name }
          : null,
        updatedAt: updatedEmployee.updatedAt,
      },
    });
  } catch (error) {
    console.error('Update HR employee error:', error);
    res.status(500).json({ success: false, message: 'Failed to update employee.' });
  }
};

export const deleteHREmployee = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  const { id } = req.params;

  if (!id) {
    res.status(400).json({ success: false, message: 'Employee ID is required.' });
    return;
  }

  try {
    const employeeId = parseInt(id as string, 10);
    
    // Check if employee exists
    const employee = await prisma.employee.findUnique({
      where: { id: employeeId },
      include: { user: true },
    });

    if (!employee) {
      res.status(404).json({ success: false, message: 'Employee not found.' });
      return;
    }

    if (isProtectedEmail(employee.user?.email) || isProtectedEmail((employee as any).email)) {
      res.status(403).json({
        success: false,
        message: PROTECTED_SYSTEM_ACCOUNT_MESSAGES.CANNOT_DELETE,
      });
      return;
    }

    // Delete employee (this will cascade delete related records)
    await prisma.employee.delete({
      where: { id: employeeId },
    });

    res.json({
      success: true,
      message: 'Employee deleted successfully.',
    });
  } catch (error) {
    console.error('Delete HR employee error:', error);
    res.status(500).json({ success: false, message: 'Failed to delete employee.' });
  }
};

export const fetchHROffices = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const offices = await prisma.office.findMany({
      where: { isActive: true },
      select: {
        id: true,
        name: true,
        code: true,
        address: true,
      },
      orderBy: { name: 'asc' },
    });

    res.json({
      success: true,
      offices,
    });
  } catch (error) {
    console.error('Fetch HR offices error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch offices.' });
  }
};

export const fetchHRDepartments = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const departments = await prisma.department.findMany({
      select: {
        id: true,
        name: true,
        code: true,
      },
      orderBy: { name: 'asc' },
    });

    res.json({
      success: true,
      departments,
    });
  } catch (error) {
    console.error('Fetch HR departments error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch departments.' });
  }
};

export const downloadExpenseReceiptPDF = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    const rawId = req.params.id as string | string[] | undefined;
    const idStr = Array.isArray(rawId) ? rawId[0] : (rawId || '');
    const expenseId = parseInt(idStr, 10);

    if (isNaN(expenseId)) {
      res.status(400).json({ success: false, message: 'Invalid expense ID parameter.' });
      return;
    }

    const expense = await prisma.expense.findUnique({
      where: { id: expenseId },
      include: {
        employee: {
          include: { department: true, office: true, store: true }
        }
      }
    });

    if (!expense) {
      res.status(404).json({ success: false, message: 'Expense claim not found.' });
      return;
    }

    // Check if uploaded receipt file exists on disk and is a PDF
    if (expense.receiptUrl) {
      try {
        const path = await import('path');
        const fs = await import('fs');
        const filename = path.basename(expense.receiptUrl);
        const filePath = path.join(process.cwd(), 'uploads', 'receipts', filename);

        if (fs.existsSync(filePath) && filename.toLowerCase().endsWith('.pdf')) {
          res.setHeader('Content-Type', 'application/pdf');
          res.setHeader('Content-Disposition', `inline; filename="receipt_${expense.id}.pdf"`);
          const stream = fs.createReadStream(filePath);
          stream.pipe(res);
          return;
        }
      } catch (fErr) {
        console.warn('Error reading uploaded receipt file, falling back to PDF generator:', fErr);
      }
    }

    const reviewDetails = {
      reviewedBy: expense.reviewedBy || 'HR Administration',
      reviewNote: expense.reviewNote || (expense.status === 'APPROVED' ? 'Approved for reimbursement' : 'Expense Record'),
      reviewedAt: expense.updatedAt || new Date()
    };

    const { pdfBuffer, filename } = await expenseReceiptService.generateExpenseReceipt(
      expense,
      expense.employee,
      reviewDetails
    );

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    res.send(pdfBuffer);
  } catch (error: any) {
    console.error('Download expense receipt PDF error:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to generate expense receipt PDF.' });
  }
};
