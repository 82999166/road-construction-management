import { newBusinessDocumentNumber, runBusinessDocumentCreation, afterBusinessDocumentCommit, businessCreationRequestKey } from "../services/businessDocumentCreation";
import {
  saveResourceBinding,
  resolveResourcePerson,
  assertLegacyCoreEditSafe,
  omitUnchangedLegacyFields,
  getLegacyCompensation,
  assertCompanyPayrollAdvance,
} from "../services/personnelLegacyBridge";
import { and, asc, count, desc, eq, gte, inArray, isNull, lte, like, or } from "drizzle-orm";
import { createHash, randomBytes } from "node:crypto";
import { parse as parseCookie } from "cookie";
import { TRPCError } from "@trpc/server";
import { isSiteOperationsSetting } from "../services/siteOperationsConfiguration";
import { z } from "zod";
import {
  assetMaintenanceRecords,
  auditLogs,
  attendanceCheckIns,
  attendanceDeviceBindings,
  attendanceRecords,
  configPublishLogs,
  constructionDailyReports,
  departmentBusinessScopes,
  dieselGuidelinePrices,
  dieselPriceAlertRules,
  dieselRefuelRecords,
  employeeInsurancePolicies,
  employeePayrollAdvances,
  employeeProfiles,
  evidenceRecords,
  financialRecords,
  inventoryTransactions,
  laborWorkers,
  machineCostRecords,
  machines,
  measurementClaims,
  measurementTakeoffRecords,
  notificationRecords,
  officialAccountDriverBindings,
  officialAccountBindings,
  organizations,
  outsourceContracts,
  positions,
  personnelPeople,
  personnelSourceLinks,
  personnelDocuments,
  payrollStatements,
  payrollGenerationSchedules,
  purchaseOrders,
  purchaseRequests,
  projects,
  rolePermissions,
  sensitiveDataAccessLogs,
  systemPermissions,
  systemRoles,
  systemSettings,
  temporaryDailyWageSettlements,
  subcontractPackages,
  transportTrips,
  transportVehicleLeaseRules,
  transportVehicles,
  vehicleFleetProfiles,
  userPermissions,
  userProfiles,
  userRoleAssignments,
  users,
} from "../../drizzle/schema";
import { DEPARTMENT_BUSINESS_MODULES } from "../../shared/department";
import { assertCertificateFileSignature } from "../../shared/domain";
import {
  calculateVehicleRegistryVolume,
  requiresVehicleCargoBox,
} from "../../shared/vehicleCargo";
import { COOKIE_NAME } from "../../shared/const";
import {
  normalizeEvidenceWatermarkTemplate,
  WATERMARK_TEMPLATE_SETTING_KEY,
} from "../../shared/watermarkTemplate";
import { INDUSTRY_ROLE_TEMPLATES } from "../../shared/industryRoleTemplates";
import { evaluateRealDataReadiness } from "../../shared/realDataReadiness";
import {
  assertSuperAdmin,
  getCurrentDataScope,
  getSuperAdminAccess,
  listLoginUsers,
  requireAuthenticatedUser,
} from "../access";
import {
  assertFleetDayWritable,
  assertMaintenanceImmutable,
  vehicleDependencies,
} from "../services/vehicleManagementPolicy";
import { initialFleetProfile } from "../services/vehicleManagementCore";
import { getDb } from "../db";
import { previewIdentityDeletion, refuseUnsafeIdentityDeletion } from "../services/projectDeletionGuard";
import { saveBusinessScope, revokeBusinessScope, revokeProjectDirectAccess } from "../services/businessScopeGovernance";
import {
  createBusinessDataBackup,
  getBusinessDataBackupDownload,
  getBusinessModuleStatistics,
  listBusinessDataBackups,
} from "../services/adminBusinessBackup";
import {
  createSelfHostDatabaseBackup,
  getSelfHostDatabaseBackupStatus,
} from "../services/selfHostDatabaseBackup";
import {
  sealUnchainedAuditLogs,
  verifyAuditIntegrityChain,
} from "../services/auditIntegrity";
import { notifyOfficialAccountBusinessEventSafely as notifyOfficialAccountBusinessEventSafelyImmediate } from "../services/businessNotifier";
import { ensureFoundationData } from "../services/foundationData";
import {
  revokeOfficialAccountDriverVehicleBinding,
  sendOfficialAccountDriverNotification,
} from "../services/officialAccountDriverBinding";
import {
  getOfficialAccountNotificationTemplateCoverage,
  getOfficialAccountTemplateSemanticMismatch,
  getPersistentBusinessTemplateEligibilityMessage,
  inspectPublishedOfficialAccountTemplateCapability,
  isPersistentBusinessTemplateEligible,
  listPublishedOfficialAccountPrivateTemplates,
  loadPublishedOfficialAccountEventConfig,
  OFFICIAL_ACCOUNT_NOTIFICATION_TEMPLATE_MATRIX,
  testPublishedOfficialAccountConfiguration,
} from "../services/officialAccountNotifier";
import {
  formatChinaSmsTime,
  inspectAliyunSmsReadiness,
  inspectAliyunSmsTemplateVariableContract,
  notifyAliyunSmsSafely as notifyAliyunSmsSafelyImmediate,
  sendAliyunSmsTest,
} from "../services/smsNotifier";
import {
  EXTERNAL_AI_SETTING_KEYS,
  getExternalAiConfigurationStatus,
  getPublishedExternalAiConfiguration,
  normalizeExternalAiBaseUrl,
  normalizeExternalAiModel,
  testExternalAiConnection,
} from "../services/externalAiApi";
import {
  ALIYUN_OSS_PHOTO_STORAGE_SETTING_KEYS,
  normalizeAliyunOssBucket,
  normalizeAliyunOssEndpoint,
  normalizeAliyunOssObjectPrefix,
  normalizeAliyunOssRegion,
  testAliyunOssPhotoStorageConnection,
} from "../services/aliyunOssPhotoStorage";
import {
  INVOICE_VERIFICATION_SETTING_KEYS,
  getInvoiceVerificationConfigurationView,
  getPublishedInvoiceVerificationConfiguration,
  normalizeTencentRegion,
  testInvoiceVerificationConnection,
} from "../services/invoiceVerification";
import {
  TENCENT_MAP_SETTING_KEYS,
  getPublishedTencentMapConfiguration,
  getTencentMapConfigurationView,
  testTencentMapConnection,
} from "../services/tencentMapService";
import {
  chinaBusinessDate,
  chinaBusinessMonth,
} from "../services/chinaBusinessTime";
import { getChinaBusinessDateRange } from "../../shared/chinaBusinessDate";
import {
  decryptSecret,
  encryptSecret,
  fingerprintSecret,
  maskSecret,
} from "../services/secretVault";
import { SUPERVISOR_REVIEW_AUTO_APPROVE_SETTING_KEY } from "../services/supervisorReview";
import {
  ATTENDANCE_DEVICE_LIMIT_SETTING_KEY,
  MAX_ATTENDANCE_DEVICE_LIMIT,
  normalizeAttendanceDeviceLimit,
} from "../services/attendanceDevicePolicy";
import {
  IDENTITY_PROVIDER_RECOVERY_URL_KEY,
  normalizeIdentityRecoveryUrl,
} from "../identityRecovery";
import {
  createLocalManagerOpenId,
  createLocalManagerPasswordHash,
  isValidLocalManagerUsername,
  normalizeLocalManagerUsername,
} from "../localAuth";
import { storageGetSignedUrl, storagePut } from "../storage";
import {
  previewInsuranceDocument,
  uploadPersonnelDocument,
} from "../services/personnelDirectory";
import {
  createHeartbeatJob,
  listHeartbeatJobs,
  updateHeartbeatJob,
} from "../_core/heartbeat";
import {
  buildMonthlyPayrollGenerationCron,
  generatePayrollDraftForEmployeeProfile,
  getEmployeePayrollAccrualPreview,
  PAYROLL_GENERATION_SCOPE_KEY,
} from "../services/payrollGeneration";
import {
  lockMachineFuelLedger,
  assertNoDuplicateMachineFuel,
} from "../services/machineFuelLedger";
import {
  deleteDieselRefuelRecord,
  lockDieselRecordForCorrection,
  dieselCorrectionWhere,
  dieselCostCorrectionWhere,
  nextDieselUpdatedAt,
} from "../services/dieselRecordCorrection";
import { protectedProcedure, router } from "../_core/trpc";
import { createInAppMessage } from "./messages";
import {
  dieselGuidelinePriceRange,
  findEffectiveDieselGuidelinePrice,
} from "../services/dieselGuidelinePrice";

/** 后台组织节点输入。父级为空表示顶级节点。 */
const organizationInput = z.object({
  id: z.number().int().positive().optional(),
  parentId: z.number().int().positive().nullable().optional(),
  code: z.string().trim().min(2).max(64),
  name: z.string().trim().min(2).max(128),
  type: z.enum([
    "group",
    "company",
    "project_department",
    "department",
    "team",
  ]),
  managerUserId: z.number().int().positive().nullable().optional(),
  costCenterCode: z.string().trim().max(64).nullable().optional(),
  sortOrder: z.number().int().min(0).max(99999).default(0),
  status: z.enum(["active", "disabled"]).default("active"),
});

/** 超级管理后台维护的车辆主数据；尺寸和装载系数仍是运输趟次理论方量计算的权威输入。 */
const vehicleManagementInput = z
  .object({
    id: z.number().int().positive().optional(),
    fleetVersion: z.number().int().min(0).optional(),
    projectId: z.number().int().positive(),
    organizationId: z.number().int().positive().nullable().optional(),
    plateNo: z
      .string()
      .trim()
      .min(4, "请填写车牌号")
      .max(32)
      .transform(value => value.toUpperCase()),
    vehicleType: z.enum([
      "dump_truck",
      "tractor",
      "mixer",
      "flatbed",
      "pickup",
      "suv",
      "other",
    ]),
    ownership: z.enum(["owned", "leased", "trip_settlement"]).default("owned"),
    ownerName: z.string().trim().max(128).nullable().optional(),
    driverUserId: z.number().int().positive().nullable().optional(),
    driverPersonId: z.number().int().positive().nullable().optional(),
    driverName: z.string().trim().max(128).nullable().optional(),
    driverPhone: z
      .string()
      .trim()
      .regex(/^[+0-9()\-\s]{6,32}$/, "请填写有效司机手机号")
      .nullable()
      .optional(),
    boxLengthMeters: z.number().min(0).max(100).default(0),
    boxWidthMeters: z.number().min(0).max(20).default(0),
    boxHeightMeters: z.number().min(0).max(20).default(0),
    loadFactor: z.number().gt(0).max(1.5).default(1),
    payloadTons: z.number().gt(0).max(9999).nullable().optional(),
    fuelTankCapacityLiters: z.number().gt(0).max(99999).nullable().optional(),
    status: z.enum(["active", "suspended", "disabled"]),
    leaseTerms: z
      .object({
        billingType: z.enum(["monthly", "daily", "hourly", "shift"]),
        rate: z.number().gt(0, "租金必须大于 0").max(999999999999.99),
        effectiveFrom: z.string().date("租赁起租日期格式应为 YYYY-MM-DD"),
        effectiveTo: z
          .string()
          .date("租赁截止日期格式应为 YYYY-MM-DD")
          .nullable()
          .optional(),
      })
      .refine(
        value => !value.effectiveTo || value.effectiveTo >= value.effectiveFrom,
        { message: "租赁截止日期不得早于起租日期", path: ["effectiveTo"] }
      )
      .nullable()
      .optional(),
  })
  .superRefine((value, ctx) => {
    if (
      requiresVehicleCargoBox(value.vehicleType) &&
      [value.boxLengthMeters, value.boxWidthMeters, value.boxHeightMeters].some(
        n => n <= 0
      )
    )
      ctx.addIssue({
        code: "custom",
        path: ["boxLengthMeters"],
        message: "货运车辆须填写真实正数货厢尺寸",
      });
    if (value.ownership !== "leased") return;
    if (!value.ownerName?.trim())
      ctx.addIssue({
        code: "custom",
        path: ["ownerName"],
        message: "外租车辆必须填写出租方",
      });
    if (!value.leaseTerms)
      ctx.addIssue({
        code: "custom",
        path: ["leaseTerms"],
        message: "外租车辆必须填写租金、计费方式和租赁起止时间",
      });
  });

/** 柴油指导价按项目和生效期维护；项目部供油记录必须采用当期有效价格。 */
const dieselGuidelinePriceInput = z
  .object({
    id: z.number().int().positive().optional(),
    projectId: z.number().int().positive(),
    pricePerLiter: z.number().gt(0, "柴油指导单价必须大于 0").max(9999.99),
    effectiveFrom: z.string().date("生效日期格式应为 YYYY-MM-DD"),
    effectiveFromAt: z.string().datetime("生效时间格式错误").optional(),
    effectiveTo: z
      .string()
      .date("截止日期格式应为 YYYY-MM-DD")
      .nullable()
      .optional(),
    effectiveToAt: z.string().datetime("截止时间格式错误").nullable().optional(),
    status: z.enum(["draft", "active", "disabled"]),
    remarks: z.string().trim().max(500).nullable().optional(),
  })
  .refine(
    value => !value.effectiveTo || value.effectiveTo >= value.effectiveFrom,
    { message: "截止日期不得早于生效日期", path: ["effectiveTo"] }
  )
  .refine(
    value =>
      !value.effectiveFromAt ||
      !value.effectiveToAt ||
      new Date(value.effectiveToAt).getTime() >
        new Date(value.effectiveFromAt).getTime(),
    { message: "截止时间必须晚于生效时间", path: ["effectiveToAt"] }
  );

const dieselRefuelInput = z
  .object({
    id: z.number().int().positive().optional(),
    expectedUpdatedAt: z.string().datetime("原记录版本时间格式错误").optional(),
    projectId: z.number().int().positive(),
    assetType: z.enum(["vehicle", "machine"]),
    vehicleId: z.number().int().positive().nullable().optional(),
    machineId: z.number().int().positive().nullable().optional(),
    transportTripId: z.number().int().positive().nullable().optional(),
    supplyMethod: z.enum(["project_supply", "external_station"]),
    stationOrSupplierName: z.string().trim().max(160).nullable().optional(),
    liters: z.number().gt(0, "加油量必须大于 0").max(999999.999),
    actualUnitPrice: z
      .number()
      .gt(0, "加油站实际单价必须大于 0")
      .max(9999.99)
      .nullable()
      .optional(),
    deductFromFreight: z.boolean().default(false),
    refueledAt: z.string().datetime("加油时间格式错误"),
    meterReading: z.number().min(0).max(999999999).nullable().optional(),
    receiptNo: z.string().trim().max(64).nullable().optional(),
    evidenceId: z.number().int().positive().nullable().optional(),
    remarks: z.string().trim().max(500).nullable().optional(),
    status: z.enum(["draft", "approved", "void"]),
  })
  .superRefine((value, ctx) => {
    if (value.assetType === "vehicle" && !value.vehicleId)
      ctx.addIssue({
        code: "custom",
        path: ["vehicleId"],
        message: "车辆供油必须选择车辆",
      });
    if (value.assetType === "machine" && !value.machineId)
      ctx.addIssue({
        code: "custom",
        path: ["machineId"],
        message: "机械供油必须选择机械",
      });
    if (value.assetType === "machine" && value.deductFromFreight)
      ctx.addIssue({
        code: "custom",
        path: ["deductFromFreight"],
        message: "机械油料不得扣减运输运费",
      });
    if (value.supplyMethod === "external_station" && !value.actualUnitPrice)
      ctx.addIssue({
        code: "custom",
        path: ["actualUnitPrice"],
        message: "加油站加油必须填写实际单价",
      });
  });

const dieselPriceAlertRuleInput = z.object({
  projectId: z.number().int().positive(),
  thresholdPercent: z
    .number()
    .gt(0, "预警阈值必须大于 0")
    .max(1000, "预警阈值不能超过 1000%")
    .default(10),
  enabled: z.boolean().default(true),
});

type DieselRefuelRow = typeof dieselRefuelRecords.$inferSelect;

/** 柴油领用不走上级审批：除受控作废外，任何保存都立即作为有效成本和结算依据。 */
export function normalizeDieselRefuelStatus(
  status: "draft" | "approved" | "void"
) {
  return status === "void" ? ("void" as const) : ("approved" as const);
}

/**
 * 现金加油以同项目、同供应商上一笔有效价格作为比较基准。该函数只计算展示/审计标记，
 * 不会改写已保存的油价或金额快照，避免历史口径被后续阈值调整影响。
 */
function calculateDieselPriceAlert(
  row: DieselRefuelRow,
  allRows: DieselRefuelRow[],
  rule?: { thresholdPercent: number | string; enabled: boolean } | null
) {
  const thresholdPercent = rule ? Number(rule.thresholdPercent) : null;
  const base = {
    isAlert: false,
    referenceUnitPrice: null as number | null,
    deviationPercent: null as number | null,
    thresholdPercent,
  };
  if (
    row.supplyMethod !== "external_station" ||
    !rule?.enabled ||
    !row.stationOrSupplierName ||
    row.status === "void"
  )
    return base;
  const rowTime = new Date(row.refueledAt).getTime();
  const previous = allRows
    .filter(
      item =>
        item.id !== row.id &&
        item.projectId === row.projectId &&
        item.supplyMethod === "external_station" &&
        item.status !== "void" &&
        item.stationOrSupplierName === row.stationOrSupplierName &&
        new Date(item.refueledAt).getTime() < rowTime
    )
    .sort(
      (a, b) =>
        new Date(b.refueledAt).getTime() - new Date(a.refueledAt).getTime()
    )[0];
  if (!previous || Number(previous.appliedUnitPrice) <= 0 || !thresholdPercent)
    return base;
  const referenceUnitPrice = Number(previous.appliedUnitPrice);
  const deviationPercent = Number(
    (
      Math.abs(
        (Number(row.appliedUnitPrice) - referenceUnitPrice) / referenceUnitPrice
      ) * 100
    ).toFixed(2)
  );
  return {
    isAlert: deviationPercent >= thresholdPercent,
    referenceUnitPrice,
    deviationPercent,
    thresholdPercent,
  };
}

const employeeProfileInput = z
  .object({
    id: z.number().int().positive().optional(),
    userId: z.number().int().positive().nullable().optional(),
    laborWorkerId: z.number().int().positive().nullable().optional(),
    projectId: z.number().int().positive().nullable().optional(),
    employeeType: z.enum(["management", "operator", "construction_worker"]),
    tradeName: z.string().trim().max(128).nullable().optional(),
    teamName: z.string().trim().max(128).nullable().optional(),
    employmentStatus: z.enum(["active", "suspended", "left"]),
    joinedAt: z.string().date().nullable().optional(),
    leftAt: z.string().date().nullable().optional(),
    salaryBasis: z.enum(["monthly", "daily", "hourly", "piecework"]),
    baseSalary: z.number().min(0).max(999999999999.99).nullable().optional(),
    phoneNumber: z
      .string()
      .trim()
      .regex(/^[0-9+\-\s()]{7,24}$/, "请输入有效手机号")
      .nullable()
      .optional(),
    bankAccount: z
      .string()
      .trim()
      .regex(/^\d{8,32}$/, "请输入有效银行卡号")
      .nullable()
      .optional(),
    bankName: z.string().trim().max(128).nullable().optional(),
    remarks: z.string().trim().max(500).nullable().optional(),
  })
  .superRefine((value, ctx) => {
    if ((value.userId ? 1 : 0) + (value.laborWorkerId ? 1 : 0) !== 1)
      ctx.addIssue({
        code: "custom",
        path: ["userId"],
        message: "员工档案必须且只能关联一名管理人员/操作员或一条劳务工人档案",
      });
    if (value.leftAt && value.joinedAt && value.leftAt < value.joinedAt)
      ctx.addIssue({
        code: "custom",
        path: ["leftAt"],
        message: "离职日期不得早于入职日期",
      });
  });

/** 花名册仅合并仍可解析到当前主数据的单一身份；失效或异常历史关联保留独立档案。 */
type CompanyRosterProfile = {
  id: number;
  userId: number | null;
  laborWorkerId: number | null;
  updatedAt: Date;
  createdAt: Date;
};

function compareEmployeeProfileRecency(
  left: CompanyRosterProfile,
  right: CompanyRosterProfile
) {
  const updatedAtDifference =
    right.updatedAt.getTime() - left.updatedAt.getTime();
  if (updatedAtDifference) return updatedAtDifference;
  const createdAtDifference =
    right.createdAt.getTime() - left.createdAt.getTime();
  if (createdAtDifference) return createdAtDifference;
  return right.id - left.id;
}

function getCompanyRosterIdentity(
  profile: CompanyRosterProfile,
  accountIds: ReadonlySet<number>,
  workerIds: ReadonlySet<number>
) {
  const associationCount =
    Number(profile.userId !== null) + Number(profile.laborWorkerId !== null);
  if (associationCount !== 1) return `profile:${profile.id}`;
  if (profile.userId !== null && accountIds.has(profile.userId))
    return `account:${profile.userId}`;
  if (profile.laborWorkerId !== null && workerIds.has(profile.laborWorkerId))
    return `worker:${profile.laborWorkerId}`;
  return `profile:${profile.id}`;
}

/**
 * 生产中保留了可追溯的重复历史档案；花名册只展示每个有效身份最近维护的规范档案。
 * 新写入由 saveProfile 阻止重复，不能借由本函数删除或改写任何历史记录。
 */
function selectCanonicalCompanyRosterProfiles<T extends CompanyRosterProfile>(
  profileRows: T[],
  accountIds: ReadonlySet<number>,
  workerIds: ReadonlySet<number>
) {
  const selectedByIdentity = new Map<string, T>();
  for (const profile of [...profileRows].sort(compareEmployeeProfileRecency)) {
    const identity = getCompanyRosterIdentity(profile, accountIds, workerIds);
    if (!selectedByIdentity.has(identity))
      selectedByIdentity.set(identity, profile);
  }
  return Array.from(selectedByIdentity.entries()).map(
    ([identity, profile]) => ({
      identity,
      profile,
    })
  );
}

/** 显式补齐全部次级排序键，避免数据库返回顺序或同名人员造成花名册顺序抖动。 */
function compareCompanyRosterEntries(
  left: {
    id: string;
    displayName: string;
    employeeType: string;
    projectId: number | null;
    teamName: string | null;
  },
  right: {
    id: string;
    displayName: string;
    employeeType: string;
    projectId: number | null;
    teamName: string | null;
  }
) {
  const displayNameDifference = left.displayName.localeCompare(
    right.displayName,
    "zh-CN"
  );
  if (displayNameDifference) return displayNameDifference;
  const employeeTypeDifference = left.employeeType.localeCompare(
    right.employeeType
  );
  if (employeeTypeDifference) return employeeTypeDifference;
  const leftProjectId = left.projectId ?? Number.MAX_SAFE_INTEGER;
  const rightProjectId = right.projectId ?? Number.MAX_SAFE_INTEGER;
  if (leftProjectId !== rightProjectId) return leftProjectId - rightProjectId;
  const teamNameDifference = (left.teamName ?? "").localeCompare(
    right.teamName ?? "",
    "zh-CN"
  );
  if (teamNameDifference) return teamNameDifference;
  return left.id.localeCompare(right.id);
}

/**
 * 花名册展示类别是由真实业务绑定派生的展示口径，并不回写员工档案 employeeType。
 * 机械/车辆关联优先于历史员工档案，避免已绑定司机因为拥有系统账号而被误示为公司管理人员。
 */
type CompanyRosterCategory =
  | "company_admin"
  | "machine_driver"
  | "dump_truck_driver"
  | "labor_team_worker"
  | "temporary_worker";

const employeePayrollAdvanceInput = z.object({
  employeeProfileId: z.number().int().positive(),
  advanceDate: z.string().date(),
  amount: z.number().positive().max(999999999999.99),
  status: z.enum(["draft", "approved", "deducted", "void"]).default("draft"),
  remarks: z.string().trim().max(500).nullable().optional(),
});

const employeeInsuranceInput = z
  .object({
    id: z.number().int().positive().optional(),
    employeeProfileId: z.number().int().positive(),
    insuranceType: z.enum([
      "work_injury",
      "accident",
      "medical",
      "employer_liability",
      "other",
    ]),
    providerName: z.string().trim().max(128).nullable().optional(),
    policyReference: z.string().trim().max(128).nullable().optional(),
    evidenceId: z.number().int().positive().nullable().optional(),
    premiumAmount: z.number().min(0).max(999999999999.99).nullable().optional(),
    coverageAmount: z
      .number()
      .min(0)
      .max(999999999999.99)
      .nullable()
      .optional(),
    purchasedAt: z.string().date(),
    expiresAt: z.string().date(),
    status: z.enum(["active", "expired", "cancelled"]),
    remarks: z.string().trim().max(500).nullable().optional(),
  })
  .refine(value => value.expiresAt >= value.purchasedAt, {
    message: "保险到期日期不得早于购买日期",
    path: ["expiresAt"],
  });

const employeeInsurancePolicyUploadInput = z.object({
  employeeProfileId: z.number().int().positive(),
  fileName: z.string().trim().min(1).max(200),
  mimeType: z.enum(["image/jpeg", "image/png", "application/pdf"]),
  base64Data: z.string().min(16).max(22_000_000),
});

const assetMaintenanceInput = z.object({
  id: z.number().int().positive().optional(),
  assetType: z.enum(["vehicle", "machine"]),
  assetId: z.number().int().positive(),
  projectId: z.number().int().positive(),
  costCategory: z.enum(["maintenance", "repair"]),
  amount: z.number().gt(0).max(999999999999.99),
  occurredAt: z.string().datetime({ offset: true }),
  serviceProvider: z.string().trim().max(160).nullable().optional(),
  meterReading: z.number().min(0).max(999999999999.99).nullable().optional(),
  nextDueAt: z.string().date().nullable().optional(),
  remarks: z.string().trim().max(500).nullable().optional(),
  status: z.enum(["draft", "approved", "settled", "void"]),
});

const roleInput = z.object({
  id: z.number().int().positive().optional(),
  code: z.string().trim().min(2).max(64),
  name: z.string().trim().min(2).max(128),
  category: z.enum(["system", "business"]).default("business"),
  description: z.string().max(1000).nullable().optional(),
  status: z.enum(["active", "disabled"]).default("active"),
});

/** 部门或已有项目的业务范围配置仅允许使用系统定义的业务模块编码。 */
const departmentBusinessScopeInput = z.object({
  scopeType: z.enum(["organization", "project"]),
  scopeId: z.number().int().positive(),
  module: z.enum([
    "CONSTRUCTION",
    "LABOR",
    "MACHINERY",
    "TRANSPORT",
    "PURCHASING",
    "MEASUREMENT",
    "CONTRACT",
    "FINANCE",
    "DIESEL",
    "EVIDENCE",
  ]),
  status: z.enum(["active", "disabled"]).default("active"),
  expectedStatus: z.enum(["active", "disabled", "absent"]).optional(),
  confirmReactivate: z.boolean().optional(),
  reason: z.string().trim().min(4).max(200).optional(),
});

/** 超级管理员只能创建普通本地账号，初始密码仅在本次请求中用于生成不可逆摘要。 */
const localManagerAccountInput = z.object({
  username: z.string().trim().min(1, "请输入登录手机号").max(32),
  displayName: z.string().trim().min(2).max(128),
  initialPassword: z.string().min(6, "初始密码至少 6 位").max(128),
  status: z.enum(["active", "disabled"]).default("active"),
  loginMode: z.enum(["pc", "mobile", "both"]).default("both"),
});

const localManagerStatusInput = z.object({
  userId: z.number().int().positive(),
  status: z.enum(["active", "disabled"]),
});

/** 编辑账号资料时仅允许维护本地登录标识、展示资料和状态，角色与数据范围仍须通过独立授权流程配置。 */
const localManagerAccountUpdateInput = z.object({
  userId: z.number().int().positive(),
  username: z.string().trim().min(1, "请输入登录手机号").max(32),
  displayName: z.string().trim().min(2).max(128),
  status: z.enum(["active", "disabled"]),
  loginMode: z.enum(["pc", "mobile", "both"]).default("both"),
});

/** 管理员重置密码不校验旧密码，但口令只在本次请求内生成不可逆摘要。 */
const localManagerPasswordResetInput = z.object({
  userId: z.number().int().positive(),
  newPassword: z.string().min(6, "新密码至少 6 位").max(128),
});

/** 服务号基础接入一次性保存：两项密钥允许在后续修订时留空以保留原有密文。 */
const officialAccountConfigurationInput = z.object({
  appId: z.string().trim().min(1, "请填写服务号 AppID").max(256),
  appSecret: z.string().max(2048),
  appUrl: z.string().trim().min(1, "请填写公众号业务跳转地址").max(1024),
  egressUrl: z
    .string()
    .trim()
    .min(1, "请填写微信 API 固定出口网关地址")
    .max(1024),
  egressSigningSecret: z.string().max(2048),
});

/** 消息与事件推送参数由后台加密维护；留空表示保留现有密文。 */
const officialAccountMessagePushConfigurationInput = z.object({
  eventToken: z.string().trim().max(32),
  encodingAesKey: z.string().trim().max(43),
});

const notificationModuleCode = z.enum([
  "purchasing",
  "measurement",
  "finance",
  "machinery",
  "transport",
  "security",
  "labor",
  "construction",
  "diesel",
  "contract",
]);
const smsEventCode = z.enum([
  "transport_load_completed",
  "transport_unload_completed",
  "transport_scan_exception",
  "diesel_refuel_completed",
  "machine_refuel_completed",
  "vehicle_expense_recorded",
  "machine_expense_recorded",
]);
const smsEventTemplateInput = z.object({
  eventCode: smsEventCode,
  templateCode: z.string().trim().max(128),
  enabled: z.boolean(),
});
const smsNotificationTestInput = z.object({
  eventCode: smsEventCode,
  recipientPhone: z
    .string()
    .trim()
    .regex(/^1[3-9]\d{9}$/, "请输入合法的中国大陆测试手机号"),
});

/** 短信凭据和模块路由由超级管理员统一维护；密钥留空表示保留已有加密值。 */
const notificationChannelConfigurationInput = z.object({
  smsEnabled: z.boolean(),
  smsProvider: z.enum(["none", "aliyun", "tencent"]),
  smsModules: z.array(notificationModuleCode).max(10),
  aliyunAccessKeyId: z.string().max(256),
  aliyunAccessKeySecret: z.string().max(2048),
  aliyunSignName: z.string().trim().max(128),
  aliyunTemplateCode: z.string().trim().max(128),
  smsEventTemplates: z.array(smsEventTemplateInput).max(7),
  tencentSecretId: z.string().max(256),
  tencentSecretKey: z.string().max(2048),
  tencentSdkAppId: z.string().trim().max(64),
  tencentSignName: z.string().trim().max(128),
  tencentTemplateId: z.string().trim().max(128),
  officialEnabled: z.boolean(),
  officialModules: z.array(notificationModuleCode).max(10),
});

/** 兼容 OpenAI Chat Completions 的外部 AI 配置；密钥后续修订留空表示保留既有密文。 */
const externalAiApiConfigurationInput = z.object({
  baseUrl: z.string().trim().min(1, "请填写 AI API 基础地址").max(1024),
  apiKey: z.string().max(4096),
  model: z.string().trim().min(1, "请填写模型名称").max(128),
  enabled: z.boolean().default(false),
});

/** OSS 密钥仅接受后台加密托管；后续编辑留空表示保留既有密文。 */
const aliyunOssPhotoStorageConfigurationInput = z.object({
  enabled: z.boolean().default(false),
  region: z.string().trim().max(64),
  endpoint: z.string().trim().max(1024),
  bucket: z.string().trim().max(128),
  objectPrefix: z.string().trim().max(128),
  accessKeyId: z.string().trim().max(256),
  accessKeySecret: z.string().max(2048),
});

/** 发票自动核验：服务商密钥仅加密托管；编辑时留空表示保留既有密文。 */
const invoiceVerificationConfigurationInput = z.object({
  enabled: z.boolean().default(false),
  provider: z.enum(["aliyun", "tencent"]),
  aliyunAccessKeyId: z.string().trim().max(256).default(""),
  aliyunAccessKeySecret: z.string().max(2048).default(""),
  tencentSecretId: z.string().trim().max(256).default(""),
  tencentSecretKey: z.string().max(2048).default(""),
  tencentRegion: z.string().trim().max(32).default(""),
});

/** 腾讯位置服务配置：Key 与可选签名密钥 SK 仅加密托管；留空表示保留既有密文，clearSecretKey 可清空 SK。 */
const tencentMapConfigurationInput = z.object({
  enabled: z.boolean().default(true),
  apiKey: z.string().trim().max(256).default(""),
  secretKey: z.string().max(512).default(""),
  clearSecretKey: z.boolean().default(false),
});

const localManagerDeleteInput = z.object({
  userId: z.number().int().positive(),
});
const wechatBindingUserInput = z.object({
  userId: z.number().int().positive(),
});

/** 删除配置必须携带当前版本，防止管理员基于旧页面误删已被他人修订的配置。 */
const settingDeleteInput = z.object({
  id: z.number().int().positive(),
  expectedVersion: z.number().int().positive(),
});

/** 工程水印模板仅维护布局、展示字段与文案，实际时间、人员、项目、定位仍由取证端和服务端产生。 */
const evidenceWatermarkTemplateInput = z
  .object({
    title: z.string().trim().min(2, "请填写水印标题").max(24),
    organizationLabel: z.string().trim().min(2, "请填写施工单位").max(48),
    footerLabel: z.string().trim().min(2, "请填写底部防伪文案").max(48),
    fields: z
      .array(
        z.enum([
          "capturedAt",
          "principal",
          "weather",
          "location",
          "coordinates",
          "organization",
          "project",
          "antiCounterfeit",
        ])
      )
      .min(2, "至少保留两项水印信息")
      .max(8),
    position: z.enum(["bottom_left", "bottom_right", "top_left", "top_right"]).optional(),
    size: z.enum(["compact", "standard"]).optional(),
  })
  .transform(value => normalizeEvidenceWatermarkTemplate(value));

/** 后台主数据删除统一走受控入口；角色授权仅撤销，不物理删除可追溯历史。 */
const masterDataRemoveInput = z.object({
  resource: z.enum([
    "organization",
    "position",
    "project",
    "vehicle",
    "role",
    "department_scope",
    "role_assignment",
  ]),
  id: z.number().int().positive(),
  reason: z.string().trim().min(4).max(200).optional(),
});

/** 全业务治理统计仅支持已校验的项目和自然月筛选，避免模糊日期或越权项目参数进入聚合查询。 */
const businessStatisticsInput = z
  .object({
    projectId: z.number().int().positive().optional(),
    period: z
      .string()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "统计期间须为 YYYY-MM")
      .optional(),
  })
  .optional();

/** API 密钥、令牌和密码类配置必须使用服务端加密托管，避免被当作普通参数保存。 */
function requiresSecretStorage(settingKey: string) {
  return /(TOKEN|SECRET|API_KEY|APP_KEY|PRIVATE_KEY|PASSWORD|CREDENTIAL|WEBHOOK)/.test(
    settingKey
  );
}

const OFFICIAL_ACCOUNT_APP_SECRET_KEY = "WECHAT_OFFICIAL_APP_SECRET";
const OFFICIAL_ACCOUNT_EVENT_SECRET_KEYS = new Set([
  "WECHAT_OFFICIAL_EVENT_TOKEN",
  "WECHAT_OFFICIAL_EVENT_AES_KEY",
]);
const OFFICIAL_ACCOUNT_EGRESS_SECRET_KEY =
  "WECHAT_OFFICIAL_EGRESS_SHARED_SECRET";
const OFFICIAL_ACCOUNT_PUBLIC_SETTING_KEYS = new Set([
  "WECHAT_OFFICIAL_APP_ID",
  "WECHAT_OFFICIAL_TEMPLATE_ID",
  "WECHAT_OFFICIAL_TEMPLATE_FIELDS",
  "WECHAT_OFFICIAL_MODULE_TEMPLATE_MAPPINGS",
  "WECHAT_OFFICIAL_APP_URL",
  "WECHAT_OFFICIAL_EGRESS_URL",
]);
const RETIRED_NOTIFICATION_SETTING_KEYS = new Set(["WECHAT_WORK_WEBHOOK"]);
const NOTIFICATION_CHANNEL_SETTING_KEYS = [
  "SMS_NOTIFICATION_ENABLED",
  "SMS_NOTIFICATION_PROVIDER",
  "SMS_NOTIFICATION_MODULES",
  "SMS_ALIYUN_ACCESS_KEY_ID",
  "SMS_ALIYUN_ACCESS_KEY_SECRET",
  "SMS_ALIYUN_SIGN_NAME",
  "SMS_ALIYUN_TEMPLATE_CODE",
  "SMS_EVENT_TEMPLATE_CONFIGS",
  "SMS_TENCENT_SECRET_ID",
  "SMS_TENCENT_SECRET_KEY",
  "SMS_TENCENT_SDK_APP_ID",
  "SMS_TENCENT_SIGN_NAME",
  "SMS_TENCENT_TEMPLATE_ID",
  "WECHAT_OFFICIAL_NOTIFICATION_ENABLED",
  "WECHAT_OFFICIAL_NOTIFICATION_MODULES",
] as const;

/** 用户已确认系统统一使用认证服务号，禁止旧企业微信机器人配置重新进入任何可生效流程。 */
function assertSupportedSettingKey(settingKey: string) {
  if (isSiteOperationsSetting(settingKey)) throw new TRPCError({ code: "BAD_REQUEST", message: "现场大屏配置仅允许通过 siteOperations 专用接口维护" });
  if (RETIRED_NOTIFICATION_SETTING_KEYS.has(settingKey)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "企业微信 Webhook 通道已退役，系统通知仅支持认证服务号",
    });
  }
}

/**
 * 认证服务号配置在数据库中与其他系统设置共用版本治理，但字段敏感级别必须固定：
 * AppSecret 只允许密文托管，其余四项为发布后的受控公开参数，避免因误标敏感导致运行时无法读取。
 */
function assertOfficialAccountSettingContract(input: {
  settingKey: string;
  value: string;
  isSensitive: boolean;
}) {
  if (
    (input.settingKey === OFFICIAL_ACCOUNT_APP_SECRET_KEY ||
      input.settingKey === OFFICIAL_ACCOUNT_EGRESS_SECRET_KEY ||
      OFFICIAL_ACCOUNT_EVENT_SECRET_KEYS.has(input.settingKey)) &&
    !input.isSensitive
  ) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "认证服务号 AppSecret 必须使用加密托管",
    });
  }
  if (
    OFFICIAL_ACCOUNT_PUBLIC_SETTING_KEYS.has(input.settingKey) &&
    input.isSensitive
  ) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message:
        "认证服务号 AppID、模板和跳转地址必须作为受控公开参数保存，不得标记为密钥",
    });
  }
  if (
    (input.settingKey === "WECHAT_OFFICIAL_APP_URL" ||
      input.settingKey === "WECHAT_OFFICIAL_EGRESS_URL") &&
    input.value.trim()
  ) {
    try {
      assertSafeIntegrationUrl(input.value.trim());
    } catch {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message:
          input.settingKey === "WECHAT_OFFICIAL_EGRESS_URL"
            ? "固定出口网关地址必须是公开 HTTPS 地址，且不得指向内网或本机"
            : "公众号业务跳转地址必须是公开 HTTPS 地址，且不得指向内网或本机",
      });
    }
  }
  if (
    input.settingKey === "WECHAT_OFFICIAL_TEMPLATE_FIELDS" &&
    input.value.trim()
  ) {
    try {
      const templateFields = JSON.parse(input.value) as unknown;
      if (
        !templateFields ||
        Array.isArray(templateFields) ||
        typeof templateFields !== "object"
      )
        throw new Error("not-object");
    } catch {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "公众号模板字段映射必须为 JSON 对象",
      });
    }
  }
}

function normalizeOfficialAccountEventToken(value: string) {
  const token = value.trim();
  if (!/^[A-Za-z0-9]{3,32}$/.test(token)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message:
        "消息推送 Token 只能使用 3–32 位英文或数字，且必须与微信公众平台填写值完全一致",
    });
  }
  return token;
}

function normalizeOfficialAccountEncodingAesKey(value: string) {
  const key = value.trim();
  if (!key) return "";
  if (!/^[A-Za-z0-9]{43}$/.test(key)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message:
        "EncodingAESKey 必须为空或 43 位英文数字；明文模式可留空，微信页面强制要求时可填写随机生成值",
    });
  }
  return key;
}

type SettingsTransaction = Parameters<
  Parameters<NonNullable<Awaited<ReturnType<typeof getDb>>>["transaction"]>[0]
>[0];

async function upsertSensitiveOfficialAccountSetting(
  tx: SettingsTransaction,
  input: {
    adminId: number;
    settingKey: string;
    displayName: string;
    secretValue: string;
    remarks: string;
  }
) {
  const [existing] = await tx
    .select()
    .from(systemSettings)
    .where(eq(systemSettings.settingKey, input.settingKey))
    .limit(1);
  if (existing) {
    const nextVersion = existing.version + 1;
    const writeResult = await tx
      .update(systemSettings)
      .set({
        category: "微信公众号服务号",
        displayName: input.displayName,
        valueJson: null,
        secretEncrypted: encryptSecret(input.secretValue),
        valuePreview: maskSecret(input.secretValue),
        isSensitive: true,
        status: "published",
        version: nextVersion,
        publishedAt: new Date(),
        remarks: input.remarks,
        updatedBy: input.adminId,
      })
      .where(
        and(
          eq(systemSettings.id, existing.id),
          eq(systemSettings.version, existing.version)
        )
      );
    assertVersionedSettingWrite(writeResult);
    const snapshot = {
      category: existing.category,
      settingKey: existing.settingKey,
      displayName: existing.displayName,
      valueJson: existing.valueJson,
      secretEncrypted: existing.secretEncrypted,
      valuePreview: existing.valuePreview,
      isSensitive: existing.isSensitive,
      remarks: existing.remarks,
    };
    await tx.insert(configPublishLogs).values({
      settingId: existing.id,
      operation: "publish",
      version: nextVersion,
      operatorId: input.adminId,
      snapshotJson: JSON.stringify(snapshot),
    });
    return;
  }
  const result = await tx.insert(systemSettings).values({
    category: "微信公众号服务号",
    settingKey: input.settingKey,
    displayName: input.displayName,
    valueJson: null,
    secretEncrypted: encryptSecret(input.secretValue),
    valuePreview: maskSecret(input.secretValue),
    isSensitive: true,
    status: "published",
    version: 1,
    publishedAt: new Date(),
    remarks: input.remarks,
    updatedBy: input.adminId,
  });
  const settingId = Number(
    (result[0] as { insertId?: number } | undefined)?.insertId ?? 0
  );
  if (settingId)
    await tx.insert(configPublishLogs).values({
      settingId,
      operation: "publish",
      version: 1,
      operatorId: input.adminId,
      snapshotJson: null,
    });
}

function buildOfficialAccountMessageCallbackUrl(
  rawAppUrl: string | null | undefined
) {
  if (!rawAppUrl?.trim()) return null;
  try {
    const appUrl = assertSafeIntegrationUrl(rawAppUrl.trim());
    return new URL("/api/official-account/messages", appUrl).toString();
  } catch {
    return null;
  }
}

function createOfficialAccountEventSignature(input: {
  token: string;
  timestamp: string;
  nonce: string;
}) {
  return createHash("sha1")
    .update([input.token, input.timestamp, input.nonce].sort().join(""))
    .digest("hex");
}

/** 只允许测试公开 HTTPS 地址，防止系统设置被误用为内网探测器。 */
function assertSafeIntegrationUrl(rawValue: string) {
  const url = new URL(rawValue);
  const blockedHosts = ["localhost", "127.0.0.1", "0.0.0.0", "::1"];
  if (
    url.protocol !== "https:" ||
    blockedHosts.includes(url.hostname) ||
    /(^10\.|^192\.168\.|^172\.(1[6-9]|2\d|3[0-1])\.)/.test(url.hostname)
  ) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "接口测试仅允许公开 HTTPS 地址，禁止内网或本机地址",
    });
  }
  return url;
}

/** 发布日志返回给前端前必须删除敏感密文；配置历史同样不得泄露密钥。 */
function sanitizeConfigSnapshot(snapshotJson: string | null) {
  if (!snapshotJson) return null;
  try {
    const snapshot = JSON.parse(snapshotJson) as Record<string, unknown>;
    delete snapshot.secretEncrypted;
    if (snapshot.isSensitive) delete snapshot.valueJson;
    return snapshot;
  } catch {
    return null;
  }
}

/**
 * 配置被删除后，历史记录仅保留版本治理所需的对象标识；不再保留配置值、密文或可恢复预览。
 * 审计索引独立保留“谁、何时、删除了哪个配置”，兼顾可追溯性与敏感信息最小化。
 */
function redactDeletedConfigSnapshot(snapshotJson: string | null) {
  if (!snapshotJson) return null;
  try {
    const snapshot = JSON.parse(snapshotJson) as Record<string, unknown>;
    delete snapshot.valueJson;
    delete snapshot.secretEncrypted;
    snapshot.valuePreview = "[已删除]";
    return JSON.stringify(snapshot);
  } catch {
    return null;
  }
}

/**
 * 安全类通知不得阻断已经完成的权限或配置写入。
 * 调用方仅传递角色、用户、配置等最小化业务标识，通知服务自身负责记录投递结果审计。
 */
function dispatchOfficialAccountSecurityNotification(
  event: Parameters<typeof notifyOfficialAccountBusinessEventSafely>[0]
) {
  void notifyOfficialAccountBusinessEventSafely(event).catch(() => undefined);
}

/** 站内安全提醒采用幂等键，投递故障只留待后续重试，不允许回滚既有授权和配置操作。 */
function dispatchInAppSecurityNotification(
  input: Parameters<typeof createInAppMessage>[0]
) {
  void createInAppMessage(input).catch(() => undefined);
}

/**
 * 配置版本既是已发布版本的展示编号，也是后台治理操作的乐观锁令牌。
 * 草稿、发布、停用和回滚都会递增版本，避免两个管理员基于同一旧版本互相覆盖。
 */
function assertExpectedSettingVersion(
  actualVersion: number,
  expectedVersion: number
) {
  if (actualVersion !== expectedVersion) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "配置已被其他管理员更新，请刷新后基于最新版本再次操作",
    });
  }
}

/** MySQL 驱动会返回受影响行数；0 行意味着条件版本锁未命中，必须停止后续审计与发布日志写入。 */
function assertVersionedSettingWrite(result: unknown) {
  const header = Array.isArray(result) ? result[0] : result;
  if (
    header &&
    typeof header === "object" &&
    "affectedRows" in header &&
    Number((header as { affectedRows?: unknown }).affectedRows) === 0
  ) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "配置版本已变化，未执行覆盖写入，请刷新后重试",
    });
  }
}

/**
 * PC 超级管理后台专用路由。
 * 每个过程先在服务端做超级管理员校验，前端路由限制只是额外体验层。
 */
export const adminRouter = router({
  /** 前端路由守卫的只读权限探测；业务管理接口仍以 assertSuperAdmin 做服务端兜底。 */
  access: protectedProcedure.query(async ({ ctx }) => {
    const user = requireAuthenticatedUser(ctx);
    const { canAccess } = await getSuperAdminAccess(ctx);
    return { userId: user.id, canAccess };
  }),

  overview: protectedProcedure.query(async ({ ctx }) => {
    await assertSuperAdmin(ctx);
    const db = await getDb();
    if (!db)
      return {
        organizations: 0,
        projects: 0,
        roles: 0,
        settings: 0,
        messages: 0,
      };
    await ensureFoundationData(db);
    const [orgRows, projectRows, roleRows, settingRows] = await Promise.all([
      db.select({ id: organizations.id }).from(organizations),
      db.select({ id: projects.id }).from(projects),
      db.select({ id: systemRoles.id }).from(systemRoles),
      db.select({ id: systemSettings.id }).from(systemSettings),
    ]);
    return {
      organizations: orgRows.length,
      projects: projectRows.length,
      roles: roleRows.length,
      settings: settingRows.length,
      messages: 0,
    };
  }),

  organization: router({
    list: protectedProcedure.query(async ({ ctx }) => {
      await assertSuperAdmin(ctx);
      const db = await getDb();
      if (!db) return [];
      return db
        .select()
        .from(organizations)
        .orderBy(organizations.sortOrder, organizations.id);
    }),
    save: protectedProcedure
      .input(organizationInput)
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db) throw new Error("数据库连接暂不可用");
        if (input.id && input.parentId === input.id) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "组织节点不能选择自身作为上级节点",
          });
        }
        if (input.parentId) {
          const [parent] = await db
            .select({
              id: organizations.id,
              parentId: organizations.parentId,
              status: organizations.status,
            })
            .from(organizations)
            .where(eq(organizations.id, input.parentId))
            .limit(1);
          if (!parent || parent.status !== "active") {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "上级组织必须是已启用的有效节点",
            });
          }
          const visited = new Set<number>([parent.id]);
          let ancestorId = parent.parentId;
          while (ancestorId) {
            if (input.id && ancestorId === input.id) {
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: "组织层级不能形成循环引用",
              });
            }
            if (visited.has(ancestorId)) {
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: "上级组织层级存在循环引用，请先修正历史数据",
              });
            }
            visited.add(ancestorId);
            const [ancestor] = await db
              .select({
                id: organizations.id,
                parentId: organizations.parentId,
                status: organizations.status,
              })
              .from(organizations)
              .where(eq(organizations.id, ancestorId))
              .limit(1);
            if (!ancestor || ancestor.status !== "active") {
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: "上级组织层级包含无效或已停用节点",
              });
            }
            ancestorId = ancestor.parentId;
          }
        }
        if (input.managerUserId) {
          const [manager] = await db
            .select({ id: users.id })
            .from(users)
            .where(eq(users.id, input.managerUserId))
            .limit(1);
          if (!manager)
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "请选择已存在的组织负责人账号",
            });
        }
        const values = {
          ...input,
          parentId: input.parentId ?? null,
          managerUserId: input.managerUserId ?? null,
          costCenterCode: input.costCenterCode ?? null,
        };
        if (input.id) {
          await db
            .update(organizations)
            .set(values)
            .where(eq(organizations.id, input.id));
        } else {
          await db.insert(organizations).values(values);
        }
        await db.insert(auditLogs).values({
          userId: admin.id,
          module: "organization",
          action: input.id ? "update" : "create",
          targetType: "organization",
          targetId: String(input.id ?? input.code),
          summary: `维护组织节点：${input.name}`,
        });
        return { success: true };
      }),
  }),

  /** 部门业务范围由超级管理员统一配置，普通人员不能通过客户端自行增加业务入口。 */
  department: router({
    listScopes: protectedProcedure.query(async ({ ctx }) => {
      await assertSuperAdmin(ctx);
      const db = await getDb();
      if (!db) return [];
      const organizationRows = await db
        .select({
          id: departmentBusinessScopes.id,
          organizationId: organizations.id,
          organizationCode: organizations.code,
          organizationName: organizations.name,
          organizationType: organizations.type,
          organizationStatus: organizations.status,
          projectId: departmentBusinessScopes.projectId,
          module: departmentBusinessScopes.module,
          status: departmentBusinessScopes.status,
          updatedAt: departmentBusinessScopes.updatedAt,
        })
        .from(departmentBusinessScopes)
        .innerJoin(
          organizations,
          eq(departmentBusinessScopes.organizationId, organizations.id)
        )
        .orderBy(
          organizations.sortOrder,
          organizations.id,
          departmentBusinessScopes.module
        );
      const validOrganizationRows = organizationRows.filter(
        row =>
          row.organizationType === "department" ||
          row.organizationType === "project_department"
      );
      const projectRows = await db
        .select({
          id: departmentBusinessScopes.id,
          projectId: projects.id,
          projectCode: projects.code,
          projectName: projects.name,
          projectStatus: projects.status,
          module: departmentBusinessScopes.module,
          status: departmentBusinessScopes.status,
          updatedAt: departmentBusinessScopes.updatedAt,
        })
        .from(departmentBusinessScopes)
        .innerJoin(
          projects,
          eq(departmentBusinessScopes.projectId, projects.id)
        )
        .orderBy(
          projects.sortOrder,
          projects.id,
          departmentBusinessScopes.module
        );
      return [
        ...validOrganizationRows.map(row => ({
          ...row,
          scopeType: "organization" as const,
          scopeId: row.organizationId,
          scopeName: row.organizationName,
          scopeCode: row.organizationCode,
          scopeStatus: row.organizationStatus,
        })),
        ...projectRows.map(row => ({
          ...row,
          scopeType: "project" as const,
          scopeId: row.projectId,
          scopeName: row.projectName,
          scopeCode: row.projectCode,
          scopeStatus: row.projectStatus,
        })),
      ].sort(
        (left, right) =>
          left.scopeType.localeCompare(right.scopeType) ||
          left.scopeName.localeCompare(right.scopeName, "zh-CN") ||
          left.module.localeCompare(right.module)
      );
    }),
    saveScope: protectedProcedure
      .input(departmentBusinessScopeInput)
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db) throw new Error("数据库连接暂不可用");
        return saveBusinessScope(db, admin.id, input);
      }),
    /** 将模块目录由服务端统一返回，确保管理端不依赖硬编码选项。 */
    modules: protectedProcedure.query(async ({ ctx }) => {
      await assertSuperAdmin(ctx);
      return DEPARTMENT_BUSINESS_MODULES;
    }),
  }),

  position: router({
    list: protectedProcedure.query(async ({ ctx }) => {
      await assertSuperAdmin(ctx);
      const db = await getDb();
      if (!db) return [];
      return db
        .select()
        .from(positions)
        .orderBy(positions.category, positions.code);
    }),
    save: protectedProcedure
      .input(
        z.object({
          id: z.number().int().positive().optional(),
          code: z.string().min(2).max(64),
          name: z.string().min(2).max(128),
          category: z.string().min(2).max(64),
          description: z.string().max(1000).nullable().optional(),
          status: z.enum(["active", "disabled"]).default("active"),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db) throw new Error("数据库连接暂不可用");
        const values = { ...input, description: input.description ?? null };
        if (input.id)
          await db
            .update(positions)
            .set(values)
            .where(eq(positions.id, input.id));
        else await db.insert(positions).values(values);
        await db.insert(auditLogs).values({
          userId: admin.id,
          module: "position",
          action: input.id ? "update" : "create",
          targetType: "position",
          targetId: String(input.id ?? input.code),
          summary: `维护岗位：${input.name}`,
        });
        return { success: true };
      }),
  }),

  project: router({
    list: protectedProcedure.query(async ({ ctx }) => {
      await assertSuperAdmin(ctx);
      const db = await getDb();
      if (!db) return [];
      return db
        .select()
        .from(projects)
        .orderBy(projects.sortOrder, projects.id);
    }),
    /** 统一 PC 业务工作区的项目选择器：非超级管理员只能取得当前角色和组织范围内的项目。 */
    listAccessible: protectedProcedure.query(async ({ ctx }) => {
      const [db, access] = await Promise.all([
        getDb(),
        getSuperAdminAccess(ctx),
      ]);
      if (!db) return [];
      const rows = await db
        .select()
        .from(projects)
        .orderBy(projects.sortOrder, projects.id);
      if (access.canAccess) return rows;

      const dataScope = await getCurrentDataScope(ctx);
      if (dataScope.hasAllProjects) return rows;
      return rows.filter(
        project =>
          dataScope.projectIds.includes(project.id) ||
          (project.organizationId !== null &&
            dataScope.organizationIds.includes(project.organizationId))
      );
    }),
    save: protectedProcedure
      .input(
        z.object({
          id: z.number().int().positive().optional(),
          parentId: z.number().int().positive().nullable().optional(),
          organizationId: z.number().int().positive().nullable().optional(),
          code: z.string().min(2).max(64),
          name: z.string().min(2).max(200),
          nodeType: z.string().min(2).max(64),
          projectType: z
            .enum(["highway", "railway", "municipal", "other"])
            .nullable()
            .optional(),
          status: z
            .enum(["planning", "active", "suspended", "completed", "archived"])
            .default("planning"),
          startDate: z.string().date().nullable().optional(),
          endDate: z.string().date().nullable().optional(),
          costCenterCode: z.string().max(64).nullable().optional(),
          takeoffReviewerUserId: z.number().int().positive().nullable().optional(),
          sortOrder: z.number().int().min(0).default(0),
          expectedStatus: z.enum(["planning", "active", "suspended", "completed", "archived"]).optional(),
          confirmRestore: z.boolean().optional(),
          reason: z.string().trim().min(4).max(200).optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db) throw new Error("数据库连接暂不可用");
        if (input.id && input.parentId === input.id) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "项目节点不能选择自身作为上级节点",
          });
        }
        if (input.parentId) {
          const [parent] = await db
            .select({
              id: projects.id,
              parentId: projects.parentId,
              status: projects.status,
            })
            .from(projects)
            .where(eq(projects.id, input.parentId))
            .limit(1);
          if (!parent || parent.status === "archived") {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "上级项目必须是未归档的有效节点",
            });
          }
          const visited = new Set<number>([parent.id]);
          let ancestorId = parent.parentId;
          while (ancestorId) {
            if (input.id && ancestorId === input.id) {
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: "项目层级不能形成循环引用",
              });
            }
            if (visited.has(ancestorId)) {
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: "上级项目层级存在循环引用，请先修正历史数据",
              });
            }
            visited.add(ancestorId);
            const [ancestor] = await db
              .select({
                id: projects.id,
                parentId: projects.parentId,
                status: projects.status,
              })
              .from(projects)
              .where(eq(projects.id, ancestorId))
              .limit(1);
            if (!ancestor || ancestor.status === "archived") {
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: "上级项目层级包含无效或已归档节点",
              });
            }
            ancestorId = ancestor.parentId;
          }
        }
        if (input.organizationId) {
          const [organization] = await db
            .select({ id: organizations.id, status: organizations.status })
            .from(organizations)
            .where(eq(organizations.id, input.organizationId))
            .limit(1);
          if (!organization || organization.status !== "active") {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "项目归属组织必须是已启用的有效节点",
            });
          }
        }
        if (input.takeoffReviewerUserId !== null && input.takeoffReviewerUserId !== undefined) {
          if (!input.id) throw new TRPCError({ code: "BAD_REQUEST", message: "请先保存项目，再指定收方复核人" });
          const [reviewer] = await db.select({ id: users.id, name: users.name, status: userProfiles.status })
            .from(users)
            .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
            .where(eq(users.id, input.takeoffReviewerUserId)).limit(1);
          if (!reviewer || reviewer.status !== "active") throw new TRPCError({ code: "BAD_REQUEST", message: "指定复核人必须是有效在职人员" });
          const now = new Date();
          const [assignment] = await db.select({ id: userRoleAssignments.id })
            .from(userRoleAssignments)
            .innerJoin(systemRoles, eq(userRoleAssignments.roleId, systemRoles.id))
            .leftJoin(projects, eq(projects.id, input.id))
            .where(and(
              eq(userRoleAssignments.userId, input.takeoffReviewerUserId),
              eq(userRoleAssignments.status, "active"),
              inArray(systemRoles.code, ["PROJECT_MANAGER", "MEASUREMENT_MANAGER"]),
              or(eq(userRoleAssignments.projectId, input.id), projects.organizationId !== null ? eq(userRoleAssignments.organizationId, projects.organizationId) : eq(userRoleAssignments.projectId, input.id)),
              or(isNull(userRoleAssignments.validFrom), lte(userRoleAssignments.validFrom, now)),
              or(isNull(userRoleAssignments.validTo), gte(userRoleAssignments.validTo, now)),
            )).limit(1);
          if (!assignment) throw new TRPCError({ code: "BAD_REQUEST", message: "指定复核人必须具备项目经理或计量负责人角色，并拥有本项目有效授权" });
        }
        if (
          input.startDate &&
          input.endDate &&
          input.endDate < input.startDate
        ) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "项目结束日期不得早于开始日期",
          });
        }
        const { expectedStatus, confirmRestore, reason, ...projectInput } = input;
        const values = {
          ...projectInput,
          parentId: input.parentId ?? null,
          organizationId: input.organizationId ?? null,
          projectType: input.projectType ?? null,
          startDate: input.startDate
            ? new Date(`${input.startDate}T00:00:00Z`)
            : null,
          endDate: input.endDate
            ? new Date(`${input.endDate}T00:00:00Z`)
            : null,
          costCenterCode: input.costCenterCode ?? null,
        };
        return db.transaction(async tx => {
          const [before] = input.id
            ? await tx.select().from(projects).where(eq(projects.id, input.id)).limit(1).for("update")
            : [];
          if (input.id && !before) throw new TRPCError({ code: "NOT_FOUND", message: "项目不存在或已删除" });
          if (expectedStatus !== undefined && before?.status !== expectedStatus) throw new TRPCError({ code: "CONFLICT", message: "项目状态已变化，请刷新后重试" });
          const restoring = before?.status === "archived" && input.status !== "archived";
          if (restoring && (!confirmRestore || !reason)) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "恢复归档项目须明确确认并填写原因；原直接授权及模块不会自动恢复" });
          if (before && (input.status === "archived" || restoring)) {
            await revokeProjectDirectAccess(tx, admin.id, before.id, reason || "项目归档，保留历史并收回直接业务授权");
          }
          if (input.id) {
            const result = await tx.update(projects).set(values).where(eq(projects.id, input.id));
            if (Number(result[0]?.affectedRows) !== 1) throw new TRPCError({ code: "CONFLICT", message: "项目保存未命中，请刷新后重试" });
          } else await tx.insert(projects).values(values);
          const [after] = await tx.select().from(projects).where(input.id ? eq(projects.id, input.id) : eq(projects.code, input.code)).limit(1);
          if (!after) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "项目保存后未找到记录" });
          await tx.insert(auditLogs).values({
            userId: admin.id, module: "project", action: restoring ? "restore" : input.id ? "update" : "create",
            targetType: "project", targetId: String(after.id), summary: `维护项目节点：${input.name}${restoring ? "；已恢复档案，直接授权须独立重新授予" : ""}`,
            beforeJson: JSON.stringify({ projectId: after.id, scopeType: "project", reason: reason ?? null, snapshot: before ?? null }),
            afterJson: JSON.stringify({ projectId: after.id, scopeType: "project", reason: reason ?? null, snapshot: after, directAccessAutoRestored: false }),
          });
          return { success: true };
        });
      }),
  }),

  employee: router({
    options: protectedProcedure.query(async ({ ctx }) => {
      await assertSuperAdmin(ctx);
      const db = await getDb();
      if (!db) return { users: [], laborWorkers: [] };
      const [accountRows, workerRows] = await Promise.all([
        db
          .select({ id: users.id, name: users.name })
          .from(users)
          .orderBy(asc(users.name)),
        db
          .select({
            id: laborWorkers.id,
            realName: laborWorkers.realName,
            teamName: laborWorkers.teamName,
            projectId: laborWorkers.projectId,
            workerCategory: laborWorkers.workerCategory,
          })
          .from(laborWorkers)
          .orderBy(asc(laborWorkers.realName)),
      ]);
      return { users: accountRows, laborWorkers: workerRows };
    }),
    listProfiles: protectedProcedure.query(async ({ ctx }) => {
      const admin = await assertSuperAdmin(ctx);
      const db = await getDb();
      if (!db) return [];
      const rows = await db
        .select()
        .from(employeeProfiles)
        .orderBy(desc(employeeProfiles.updatedAt));

      if (!rows.length) return [];

      // 员工档案的历史重复记录必须保留审计，但日常台账、导出和维护只能
      // 使用同一有效身份最近维护的规范档案。绝不按姓名、手机号或银行卡猜测身份。
      const [accountRows, workerRows, policyRows] = await Promise.all([
        db.select({ id: users.id, name: users.name }).from(users),
        db
          .select({
            id: laborWorkers.id,
            realName: laborWorkers.realName,
            teamName: laborWorkers.teamName,
            projectId: laborWorkers.projectId,
          })
          .from(laborWorkers),
        db
          .select()
          .from(employeeInsurancePolicies)
          .where(
            inArray(
              employeeInsurancePolicies.employeeProfileId,
              rows.map(profile => profile.id)
            )
          ),
      ]);
      const accountById = new Map(
        accountRows.map(account => [account.id, account])
      );
      const workerById = new Map(workerRows.map(worker => [worker.id, worker]));
      const accountIds = new Set(accountById.keys());
      const workerIds = new Set(workerById.keys());
      const profilesByIdentity = new Map<string, typeof rows>();
      for (const profile of rows) {
        const identity = getCompanyRosterIdentity(
          profile,
          accountIds,
          workerIds
        );
        const groupedProfiles = profilesByIdentity.get(identity) ?? [];
        groupedProfiles.push(profile);
        profilesByIdentity.set(identity, groupedProfiles);
      }
      const policiesByProfileId = new Map<number, typeof policyRows>();
      for (const policy of policyRows) {
        const policies =
          policiesByProfileId.get(policy.employeeProfileId) ?? [];
        policies.push(policy);
        policiesByProfileId.set(policy.employeeProfileId, policies);
      }
      const canonicalProfiles = selectCanonicalCompanyRosterProfiles(
        rows,
        accountIds,
        workerIds
      );
      return Promise.all(
        canonicalProfiles.map(async ({ identity, profile }) => {
          const groupedProfiles = profilesByIdentity.get(identity) ?? [profile];
          const user = profile.userId
            ? accountById.get(profile.userId)
            : undefined;
          const worker = profile.laborWorkerId
            ? workerById.get(profile.laborWorkerId)
            : undefined;
          const policies = groupedProfiles
            .flatMap(item => policiesByProfileId.get(item.id) ?? [])
            .sort(
              (left, right) =>
                new Date(right.expiresAt).getTime() -
                new Date(left.expiresAt).getTime()
            );
          const policyViews = await Promise.all(
            policies.map(async policy => {
              const [link] = policy.evidenceId
                ? await db
                    .select()
                    .from(personnelSourceLinks)
                    .where(
                      and(
                        eq(personnelSourceLinks.sourceType, "profile"),
                        eq(
                          personnelSourceLinks.sourceId,
                          policy.employeeProfileId
                        )
                      )
                    )
                    .limit(1)
                : [];
              const [person] =
                policy.evidenceId && !link
                  ? await db
                      .select({ id: personnelPeople.id })
                      .from(personnelPeople)
                      .where(
                        eq(
                          personnelPeople.legacyProfileId,
                          policy.employeeProfileId
                        )
                      )
                      .limit(1)
                  : [];
              const personId = link?.personId ?? person?.id;
              const evidence = personId
                ? await previewInsuranceDocument(
                    personId,
                    policy.id,
                    admin.id
                  ).catch(() => null)
                : null;
              return {
                ...policy,
                evidence,
              };
            })
          );
          const today = new Date().toISOString().slice(0, 10);
          const expiringCutoff = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
            .toISOString()
            .slice(0, 10);
          const activePolicies = policies.filter(
            policy => policy.status === "active"
          );
          const insuranceStatus = activePolicies.some(
            policy => policy.expiresAt < new Date(`${today}T00:00:00Z`)
          )
            ? "expired"
            : activePolicies.some(
                  policy =>
                    policy.expiresAt <= new Date(`${expiringCutoff}T00:00:00Z`)
                )
              ? "expiring"
              : activePolicies.length
                ? "active"
                : "missing";
          return {
            ...profile,
            displayName: user?.name ?? worker?.realName ?? "未命名员工",
            localUsername: null,
            laborTeamName: worker?.teamName ?? null,
            policies: policyViews,
            insuranceStatus,
            historicalDuplicateProfileCount: Math.max(
              0,
              groupedProfiles.length - 1
            ),
          };
        })
      );
    }),
    /**
     * 公司人员花名册汇总：保留三类原始人员主数据的可追溯来源，但不向页面暴露
     * 手机号、登录账号、证件或资金字段。员工档案优先；未建档的账号、实名工人补齐展示。
     */
    listCompanyRoster: protectedProcedure.query(async ({ ctx }) => {
      await assertSuperAdmin(ctx);
      const db = await getDb();
      if (!db) return [];
      const [
        profileRows,
        accountRows,
        workerRows,
        projectRows,
        userProfileRows,
        positionRows,
        attendanceRows,
        checkInRows,
        payrollRows,
        dailyWageRows,
        machineDriverRows,
        dumpTruckDriverRows,
      ] = await Promise.all([
        db.select().from(employeeProfiles),
        db
          .select({
            id: users.id,
            name: users.name,
            localAccountStatus: users.localAccountStatus,
            loginMethod: users.loginMethod,
          })
          .from(users),
        db
          .select({
            id: laborWorkers.id,
            realName: laborWorkers.realName,
            projectId: laborWorkers.projectId,
            teamName: laborWorkers.teamName,
            workerCategory: laborWorkers.workerCategory,
            attendanceStatus: laborWorkers.attendanceStatus,
            entryDate: laborWorkers.entryDate,
            phoneEncrypted: laborWorkers.phoneEncrypted,
            bankAccountEncrypted: laborWorkers.bankAccountEncrypted,
            bankName: laborWorkers.bankName,
          })
          .from(laborWorkers),
        db.select({ id: projects.id, name: projects.name }).from(projects),
        db
          .select({
            userId: userProfiles.userId,
            phoneMasked: userProfiles.phoneMasked,
            phoneEncrypted: userProfiles.phoneEncrypted,
            bankAccountEncrypted: userProfiles.bankAccountEncrypted,
            bankName: userProfiles.bankName,
            positionId: userProfiles.positionId,
          })
          .from(userProfiles),
        db.select({ id: positions.id, name: positions.name }).from(positions),
        db
          .select({
            workerId: attendanceRecords.workerId,
            attendanceDate: attendanceRecords.attendanceDate,
            workHours: attendanceRecords.workHours,
            overtimeHours: attendanceRecords.overtimeHours,
            status: attendanceRecords.status,
          })
          .from(attendanceRecords),
        db
          .select({
            userId: attendanceCheckIns.userId,
            businessDate: attendanceCheckIns.businessDate,
            checkedInAt: attendanceCheckIns.checkedInAt,
            checkedOutAt: attendanceCheckIns.checkedOutAt,
          })
          .from(attendanceCheckIns),
        db
          .select({
            workerId: payrollStatements.workerId,
            period: payrollStatements.period,
            payableAmount: payrollStatements.payableAmount,
            actualAmount: payrollStatements.actualAmount,
            status: payrollStatements.status,
          })
          .from(payrollStatements),
        db
          .select({
            workerId: temporaryDailyWageSettlements.workerId,
            settlementDate: temporaryDailyWageSettlements.settlementDate,
            payableAmount: temporaryDailyWageSettlements.payableAmount,
            actualAmount: temporaryDailyWageSettlements.actualAmount,
            status: temporaryDailyWageSettlements.status,
          })
          .from(temporaryDailyWageSettlements),
        // 仅读取当前业务绑定所需的 ID 与项目，不读取司机姓名、电话或任何加密字段。
        db
          .select({
            projectId: machines.projectId,
            operatorUserId: machines.operatorUserId,
          })
          .from(machines),
        db
          .select({
            projectId: transportVehicles.projectId,
            vehicleType: transportVehicles.vehicleType,
            driverUserId: transportVehicles.driverUserId,
          })
          .from(transportVehicles),
      ]);
      const [directoryRows, directoryLinks] = await Promise.all([
        db
          .select({
            id: personnelPeople.id,
            userId: personnelPeople.userId,
            legacyWorkerId: personnelPeople.legacyWorkerId,
            phoneEncrypted: personnelPeople.phoneEncrypted,
            bankAccountEncrypted: personnelPeople.bankAccountEncrypted,
            bankName: personnelPeople.bankName,
          })
          .from(personnelPeople),
        db
          .select({
            personId: personnelSourceLinks.personId,
            sourceType: personnelSourceLinks.sourceType,
            sourceId: personnelSourceLinks.sourceId,
          })
          .from(personnelSourceLinks),
      ]);
      const directoryById = new Map(
        directoryRows.map(person => [person.id, person])
      );
      const directoryByUser = new Map<
        number,
        (typeof directoryRows)[number] | null
      >();
      const directoryByWorker = new Map<
        number,
        (typeof directoryRows)[number] | null
      >();
      const registerDirectorySource = (
        map: typeof directoryByUser,
        sourceId: number | null,
        person: (typeof directoryRows)[number] | null
      ) => {
        if (!sourceId) return;
        if (map.has(sourceId) && map.get(sourceId)?.id !== person?.id)
          map.set(sourceId, null);
        else map.set(sourceId, person);
      };
      for (const person of directoryRows) {
        registerDirectorySource(directoryByUser, person.userId, person);
        registerDirectorySource(
          directoryByWorker,
          person.legacyWorkerId,
          person
        );
      }
      for (const link of directoryLinks) {
        if (link.sourceType === "user")
          registerDirectorySource(
            directoryByUser,
            link.sourceId,
            directoryById.get(link.personId) ?? null
          );
        if (link.sourceType === "worker")
          registerDirectorySource(
            directoryByWorker,
            link.sourceId,
            directoryById.get(link.personId) ?? null
          );
      }
      const accountById = new Map(
        accountRows.map(account => [account.id, account])
      );
      const workerById = new Map(workerRows.map(worker => [worker.id, worker]));
      const accountIds = new Set(accountById.keys());
      const workerIds = new Set(workerById.keys());
      const machineProjectsByDriverId = new Map<number, Set<number>>();
      const dumpTruckProjectsByDriverId = new Map<number, Set<number>>();
      const registerDriverProject = (
        projectsByDriverId: Map<number, Set<number>>,
        userId: number | null,
        projectId: number | null
      ) => {
        // 资源表没有数据库外键时，悬空账号不得被用于花名册人员分类。
        if (!userId || !accountIds.has(userId)) return;
        const projects = projectsByDriverId.get(userId) ?? new Set<number>();
        if (projectId) projects.add(projectId);
        projectsByDriverId.set(userId, projects);
      };
      for (const machine of machineDriverRows)
        registerDriverProject(
          machineProjectsByDriverId,
          machine.operatorUserId,
          machine.projectId
        );
      for (const vehicle of dumpTruckDriverRows) {
        if (vehicle.vehicleType !== "dump_truck") continue;
        registerDriverProject(
          dumpTruckProjectsByDriverId,
          vehicle.driverUserId,
          vehicle.projectId
        );
      }
      const resolveRosterCategory = (input: {
        userId: number | null;
        workerCategory:
          | "company_admin"
          | "labor_team"
          | "temporary_daily"
          | null;
        employeeType: "management" | "operator" | "construction_worker" | null;
        loginMethod: string | null | undefined;
      }): {
        rosterCategory: CompanyRosterCategory;
        roleSources: CompanyRosterCategory[];
      } => {
        if (input.workerCategory === "temporary_daily")
          return {
            rosterCategory: "temporary_worker" as const,
            roleSources: ["temporary_worker" as const],
          };
        if (input.workerCategory === "labor_team")
          return {
            rosterCategory: "labor_team_worker" as const,
            roleSources: ["labor_team_worker" as const],
          };
        const roleSources: CompanyRosterCategory[] = [];
        if (input.userId && dumpTruckProjectsByDriverId.has(input.userId))
          roleSources.push("dump_truck_driver");
        if (
          input.userId &&
          (machineProjectsByDriverId.has(input.userId) ||
            input.employeeType === "operator")
        )
          roleSources.push("machine_driver");
        // local_driver 仅是当前资源绑定丢失时的降级显示依据，不能通过姓名或手机号反查司机。
        if (
          input.userId &&
          input.loginMethod === "local_driver" &&
          !roleSources.includes("dump_truck_driver")
        )
          roleSources.push("dump_truck_driver");
        if (roleSources.includes("dump_truck_driver"))
          return { rosterCategory: "dump_truck_driver" as const, roleSources };
        if (roleSources.includes("machine_driver"))
          return { rosterCategory: "machine_driver" as const, roleSources };
        return {
          rosterCategory: "company_admin" as const,
          roleSources: ["company_admin" as const],
        };
      };
      const getBoundProjectId = (userId: number | null) => {
        if (!userId) return null;
        const projectIds: number[] = [];
        dumpTruckProjectsByDriverId
          .get(userId)
          ?.forEach(projectId => projectIds.push(projectId));
        machineProjectsByDriverId
          .get(userId)
          ?.forEach(projectId => projectIds.push(projectId));
        const distinctProjectIds = projectIds.filter(
          (projectId, index) => projectIds.indexOf(projectId) === index
        );
        return distinctProjectIds.length === 1
          ? (distinctProjectIds[0] ?? null)
          : null;
      };
      const projectNameById = new Map(
        projectRows.map(project => [project.id, project.name])
      );
      const userProfileById = new Map(
        userProfileRows.map(profile => [profile.userId, profile])
      );
      const positionNameById = new Map(
        positionRows.map(position => [position.id, position.name])
      );
      const attendanceByWorker = new Map<number, typeof attendanceRows>();
      for (const row of attendanceRows)
        attendanceByWorker.set(row.workerId, [
          ...(attendanceByWorker.get(row.workerId) ?? []),
          row,
        ]);
      const checkInsByUser = new Map<number, typeof checkInRows>();
      for (const row of checkInRows)
        checkInsByUser.set(row.userId, [
          ...(checkInsByUser.get(row.userId) ?? []),
          row,
        ]);
      const payrollByWorker = new Map<
        number,
        Array<{
          period: string;
          payableAmount: string;
          actualAmount: string;
          status: string;
        }>
      >();
      for (const row of payrollRows)
        payrollByWorker.set(row.workerId, [
          ...(payrollByWorker.get(row.workerId) ?? []),
          row,
        ]);
      for (const row of dailyWageRows)
        payrollByWorker.set(row.workerId, [
          ...(payrollByWorker.get(row.workerId) ?? []),
          {
            period: String(row.settlementDate),
            payableAmount: row.payableAmount,
            actualAmount: row.actualAmount,
            status: row.status,
          },
        ]);
      const getDetail = (
        userId: number | null,
        workerId: number | null,
        baseSalary: string | number | null,
        salaryBasis: string | null,
        profileTradeName: string | null = null
      ) => {
        const workerAttendance = workerId
          ? (attendanceByWorker.get(workerId) ?? [])
          : [];
        const userCheckIns = userId ? (checkInsByUser.get(userId) ?? []) : [];
        const wageRows = workerId ? (payrollByWorker.get(workerId) ?? []) : [];
        const latestWage = [...wageRows].sort((left, right) =>
          String(right.period).localeCompare(String(left.period))
        )[0];
        const userProfile = userId ? userProfileById.get(userId) : undefined;
        const worker = workerId ? workerById.get(workerId) : undefined;
        const linkedWorker = workerId
          ? directoryByWorker.get(workerId)
          : undefined;
        const linkedUser = userId ? directoryByUser.get(userId) : undefined;
        const authority =
          linkedWorker !== undefined &&
          linkedUser !== undefined &&
          linkedWorker?.id !== linkedUser?.id
            ? null
            : linkedWorker !== undefined
              ? linkedWorker
              : linkedUser;
        const phoneMasked =
          authority !== undefined
            ? authority?.phoneEncrypted
              ? decryptSecret(authority.phoneEncrypted)
              : null
            : worker?.phoneEncrypted
              ? decryptSecret(worker.phoneEncrypted)
              : userProfile?.phoneEncrypted
                ? decryptSecret(userProfile.phoneEncrypted)
                : (userProfile?.phoneMasked ?? null);
        return {
          contactPhoneMasked: phoneMasked,
          bankAccountMasked:
            authority !== undefined
              ? authority?.bankAccountEncrypted
                ? decryptSecret(authority.bankAccountEncrypted)
                : null
              : worker?.bankAccountEncrypted
                ? decryptSecret(worker.bankAccountEncrypted)
                : userProfile?.bankAccountEncrypted
                  ? decryptSecret(userProfile.bankAccountEncrypted)
                  : null,
          bankName:
            authority !== undefined
              ? (authority?.bankName ?? null)
              : (worker?.bankName ?? userProfile?.bankName ?? null),
          tradeName:
            profileTradeName ||
            (userProfile?.positionId
              ? (positionNameById.get(userProfile.positionId) ?? null)
              : (worker?.teamName ?? null)),
          baseSalary,
          attendanceDays: workerAttendance.length,
          workHours: workerAttendance.reduce(
            (sum, row) => sum + Number(row.workHours),
            0
          ),
          overtimeHours: workerAttendance.reduce(
            (sum, row) => sum + Number(row.overtimeHours),
            0
          ),
          confirmedAttendanceDays: workerAttendance.filter(
            row => row.status !== "draft"
          ).length,
          mobileCheckInDays: userCheckIns.length,
          latestAttendanceDate:
            workerAttendance
              .map(row => row.attendanceDate)
              .sort()
              .at(-1) ??
            userCheckIns
              .map(row => row.businessDate)
              .sort()
              .at(-1) ??
            null,
          latestPayrollPeriod: latestWage?.period ?? null,
          latestPayableAmount: latestWage?.payableAmount ?? null,
          latestActualAmount: latestWage?.actualAmount ?? null,
          latestPayrollStatus: latestWage?.status ?? null,
        };
      };
      const canonicalProfiles = selectCanonicalCompanyRosterProfiles(
        profileRows,
        accountIds,
        workerIds
      );
      const linkedAccountIds = new Set(
        canonicalProfiles.flatMap(({ identity }) =>
          identity.startsWith("account:")
            ? [Number(identity.slice("account:".length))]
            : []
        )
      );
      const linkedWorkerIds = new Set(
        canonicalProfiles.flatMap(({ identity }) =>
          identity.startsWith("worker:")
            ? [Number(identity.slice("worker:".length))]
            : []
        )
      );
      const profileEntries = canonicalProfiles.map(({ profile, identity }) => {
        const account = profile.userId
          ? accountById.get(profile.userId)
          : undefined;
        const worker = profile.laborWorkerId
          ? workerById.get(profile.laborWorkerId)
          : undefined;
        const category = resolveRosterCategory({
          userId: profile.userId ?? null,
          workerCategory: worker?.workerCategory ?? null,
          employeeType: profile.employeeType,
          loginMethod: account?.loginMethod,
        });
        const projectId =
          profile.projectId ??
          worker?.projectId ??
          getBoundProjectId(profile.userId ?? null);
        return {
          profileId: profile.id,
          userId: profile.userId,
          laborWorkerId: profile.laborWorkerId,
          id: identity,
          displayName: account?.name ?? worker?.realName ?? "未命名员工",
          employeeType: profile.employeeType,
          workerCategory: worker?.workerCategory ?? null,
          ...category,
          employmentStatus: profile.employmentStatus,
          projectId,
          projectName: projectId
            ? (projectNameById.get(projectId) ?? "项目待同步")
            : null,
          teamName: profile.teamName ?? worker?.teamName ?? null,
          joinedAt: profile.joinedAt ?? worker?.entryDate ?? null,
          salaryBasis: profile.salaryBasis,
          ...getDetail(
            profile.userId ?? null,
            profile.laborWorkerId ?? null,
            profile.baseSalary,
            profile.salaryBasis,
            profile.tradeName
          ),
          profileComplete: true,
        } as const;
      });
      const unprofiledAccounts = accountRows
        .filter(account => !linkedAccountIds.has(account.id))
        .map(account => {
          const category = resolveRosterCategory({
            userId: account.id,
            workerCategory: null,
            employeeType: null,
            loginMethod: account.loginMethod,
          });
          const projectId = getBoundProjectId(account.id);
          return {
            profileId: null,
            userId: account.id,
            laborWorkerId: null,
            id: `account:${account.id}`,
            displayName: account.name ?? "未命名公司人员",
            employeeType: "management" as const,
            workerCategory: null,
            ...category,
            employmentStatus:
              account.localAccountStatus === "disabled"
                ? ("suspended" as const)
                : ("active" as const),
            projectId,
            projectName: projectId
              ? (projectNameById.get(projectId) ?? "项目待同步")
              : null,
            teamName: null,
            joinedAt: null,
            salaryBasis: null,
            ...getDetail(account.id, null, null, null),
            profileComplete: false,
          };
        });
      const unprofiledWorkers = workerRows
        .filter(worker => !linkedWorkerIds.has(worker.id))
        .map(worker => {
          const category = resolveRosterCategory({
            userId: null,
            workerCategory: worker.workerCategory,
            employeeType:
              worker.workerCategory === "company_admin"
                ? "management"
                : "construction_worker",
            loginMethod: null,
          });
          return {
            profileId: null,
            userId: null,
            laborWorkerId: worker.id,
            id: `worker:${worker.id}`,
            displayName: worker.realName,
            employeeType:
              worker.workerCategory === "company_admin"
                ? ("management" as const)
                : ("construction_worker" as const),
            workerCategory: worker.workerCategory,
            ...category,
            employmentStatus:
              worker.attendanceStatus === "left"
                ? ("left" as const)
                : worker.attendanceStatus === "active"
                  ? ("active" as const)
                  : ("pending" as const),
            projectId: worker.projectId,
            projectName: projectNameById.get(worker.projectId) ?? "项目待同步",
            teamName: worker.teamName,
            joinedAt: worker.entryDate,
            salaryBasis: null,
            ...getDetail(null, worker.id, null, null),
            profileComplete: false,
          };
        });
      return [
        ...profileEntries,
        ...unprofiledAccounts,
        ...unprofiledWorkers,
      ].sort(compareCompanyRosterEntries);
    }),
    compensationDetails: protectedProcedure
      .input(
        z.object({
          employeeProfileId: z.number().int().positive(),
          period: z
            .string()
            .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
            .optional(),
          asOfDate: z.string().date().optional(),
        })
      )
      .query(async ({ ctx, input }) => {
        await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db)
          return { payroll: [], dailyWage: [], advances: [], accrual: null };
        const [profile] = await db
          .select({
            id: employeeProfiles.id,
            laborWorkerId: employeeProfiles.laborWorkerId,
          })
          .from(employeeProfiles)
          .where(eq(employeeProfiles.id, input.employeeProfileId))
          .limit(1);
        if (!profile)
          throw new TRPCError({ code: "NOT_FOUND", message: "员工档案不存在" });
        const workerId = profile.laborWorkerId;
        const period = input.period ?? chinaBusinessMonth(new Date());
        const asOfDate = input.asOfDate ?? chinaBusinessDate(new Date());
        const [payroll, dailyWage, advances, accrual] = await Promise.all([
          workerId
            ? db
                .select({
                  id: payrollStatements.id,
                  period: payrollStatements.period,
                  payableAmount: payrollStatements.payableAmount,
                  deductionAmount: payrollStatements.deductionAmount,
                  actualAmount: payrollStatements.actualAmount,
                  status: payrollStatements.status,
                  paidAt: payrollStatements.paidAt,
                })
                .from(payrollStatements)
                .where(eq(payrollStatements.workerId, workerId))
                .orderBy(desc(payrollStatements.period))
            : Promise.resolve([]),
          workerId
            ? db
                .select({
                  id: temporaryDailyWageSettlements.id,
                  settlementDate: temporaryDailyWageSettlements.settlementDate,
                  payableAmount: temporaryDailyWageSettlements.payableAmount,
                  actualAmount: temporaryDailyWageSettlements.actualAmount,
                  status: temporaryDailyWageSettlements.status,
                  paidAt: temporaryDailyWageSettlements.paidAt,
                })
                .from(temporaryDailyWageSettlements)
                .where(eq(temporaryDailyWageSettlements.workerId, workerId))
                .orderBy(desc(temporaryDailyWageSettlements.settlementDate))
            : Promise.resolve([]),
          db
            .select({
              id: employeePayrollAdvances.id,
              advanceDate: employeePayrollAdvances.advanceDate,
              amount: employeePayrollAdvances.amount,
              status: employeePayrollAdvances.status,
              remarks: employeePayrollAdvances.remarks,
              createdAt: employeePayrollAdvances.createdAt,
            })
            .from(employeePayrollAdvances)
            .where(
              eq(
                employeePayrollAdvances.employeeProfileId,
                input.employeeProfileId
              )
            )
            .orderBy(desc(employeePayrollAdvances.advanceDate)),
          getEmployeePayrollAccrualPreview(
            input.employeeProfileId,
            period,
            asOfDate
          ),
        ]);
        const approvedAdvanceAmount = advances
          .filter(
            item =>
              item.status === "approved" &&
              chinaBusinessDate(item.advanceDate) <= asOfDate
          )
          .reduce((sum, item) => sum + Number(item.amount), 0);
        return {
          payroll,
          dailyWage,
          advances,
          accrual: { ...accrual, approvedAdvanceAmount },
        };
      }),
    generatePayrollDraft: protectedProcedure
      .input(
        z.object({
          employeeProfileId: z.number().int().positive(),
          period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const result = await generatePayrollDraftForEmployeeProfile({
          ...input,
          actorUserId: admin.id,
          source: "manual",
        });
        if (result.status === "blocked") {
          throw new TRPCError({ code: "BAD_REQUEST", message: result.reason });
        }
        return result;
      }),
    getPayrollGenerationSchedule: protectedProcedure.query(async ({ ctx }) => {
      await assertSuperAdmin(ctx);
      const db = await getDb();
      if (!db) return null;
      const [schedule] = await db
        .select()
        .from(payrollGenerationSchedules)
        .where(
          eq(payrollGenerationSchedules.scopeKey, PAYROLL_GENERATION_SCOPE_KEY)
        )
        .limit(1);
      return (
        schedule ?? {
          enabled: false,
          timezone: "Asia/Shanghai",
          generationDay: 1,
          generationHour: 9,
          generationMinute: 5,
          scheduleCronTaskUid: null,
          lastAttemptedAt: null,
          lastSuccessfulPeriod: null,
          lastResultJson: null,
        }
      );
    }),
    savePayrollGenerationSchedule: protectedProcedure
      .input(
        z.object({
          enabled: z.boolean(),
          generationDay: z.number().int().min(1).max(28).default(1),
          generationHour: z.number().int().min(0).max(23).default(9),
          generationMinute: z.number().int().min(0).max(59).default(5),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db)
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "数据库连接暂不可用",
          });
        const [existing] = await db
          .select()
          .from(payrollGenerationSchedules)
          .where(
            eq(
              payrollGenerationSchedules.scopeKey,
              PAYROLL_GENERATION_SCOPE_KEY
            )
          )
          .limit(1);
        let taskUid = existing?.scheduleCronTaskUid ?? null;
        const sessionValue =
          parseCookie(ctx.req.headers.cookie ?? "")[COOKIE_NAME] ?? "";
        const sessionToken = decodeURIComponent(sessionValue);
        if (input.enabled) {
          if (process.env.NODE_ENV !== "production") {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "请先发布本版本到正式站点，再启用每月自动工资草稿任务",
            });
          }
          const cron = buildMonthlyPayrollGenerationCron(
            input.generationDay,
            input.generationHour,
            input.generationMinute
          );
          if (taskUid) {
            await updateHeartbeatJob(
              taskUid,
              {
                cron,
                path: "/api/scheduled/monthly-payroll-draft-generation",
                method: "POST",
                payload: {},
                description: "每月按已确认考勤生成上一自然月工资草稿",
                enable: true,
              },
              sessionToken
            );
          } else {
            try {
              const created = await createHeartbeatJob(
                {
                  name: "monthly-payroll-draft-generation",
                  cron,
                  path: "/api/scheduled/monthly-payroll-draft-generation",
                  method: "POST",
                  payload: {},
                  description: "每月按已确认考勤生成上一自然月工资草稿",
                },
                sessionToken
              );
              taskUid = created.taskUid;
            } catch (error) {
              if (
                !(error instanceof Error) ||
                !error.message.includes("already_exists")
              )
                throw error;
              const jobs = await listHeartbeatJobs(sessionToken, {
                page: 1,
                pageSize: 100,
              });
              const matched = jobs.jobs.find(
                job =>
                  job.name === "monthly-payroll-draft-generation" &&
                  job.callbackPath ===
                    "/api/scheduled/monthly-payroll-draft-generation"
              );
              if (!matched)
                throw new TRPCError({
                  code: "CONFLICT",
                  message:
                    "工资草稿定时任务已存在但未读取到任务标识，请刷新后重试",
                });
              taskUid = matched.taskUid;
              await updateHeartbeatJob(
                taskUid,
                {
                  cron,
                  path: "/api/scheduled/monthly-payroll-draft-generation",
                  method: "POST",
                  payload: {},
                  description: "每月按已确认考勤生成上一自然月工资草稿",
                  enable: true,
                },
                sessionToken
              );
            }
          }
        } else if (taskUid) {
          await updateHeartbeatJob(taskUid, { enable: false }, sessionToken);
        }
        const values = {
          enabled: input.enabled,
          timezone: "Asia/Shanghai",
          generationDay: input.generationDay,
          generationHour: input.generationHour,
          generationMinute: input.generationMinute,
          scheduleCronTaskUid: taskUid,
          updatedBy: admin.id,
        };
        if (existing)
          await db
            .update(payrollGenerationSchedules)
            .set(values)
            .where(eq(payrollGenerationSchedules.id, existing.id));
        else
          await db.insert(payrollGenerationSchedules).values({
            scopeKey: PAYROLL_GENERATION_SCOPE_KEY,
            ...values,
            createdBy: admin.id,
          });
        await db.insert(auditLogs).values({
          userId: admin.id,
          module: "labor",
          action: "save_payroll_generation_schedule",
          targetType: "payroll_generation_schedule",
          targetId: PAYROLL_GENERATION_SCOPE_KEY,
          summary: input.enabled
            ? `启用每月 ${input.generationDay} 日 ${String(input.generationHour).padStart(2, "0")}:${String(input.generationMinute).padStart(2, "0")} 自动生成上月工资草稿`
            : "停用每月自动工资草稿生成",
        });
        return { success: true, taskUid };
      }),
    saveAdvance: protectedProcedure
      .input(z.intersection(employeePayrollAdvanceInput, z.object({ documentRequestKey: z.string().trim().min(1).max(128).optional() })))
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db)
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "数据库连接暂不可用",
          });
        return runBusinessDocumentCreation(db, { actorId: admin.id, scope: "payroll:advance", projectId: null, input , revalidate: async () => { await assertSuperAdmin(ctx); }}, async db => {
        return db.transaction(async db => {
          const [profile] = await db
            .select({
              id: employeeProfiles.id,
              laborWorkerId: employeeProfiles.laborWorkerId,
              projectId: employeeProfiles.projectId,
            })
            .from(employeeProfiles)
            .where(eq(employeeProfiles.id, input.employeeProfileId))
            .limit(1);
          if (!profile)
            throw new TRPCError({
              code: "NOT_FOUND",
              message: "员工档案不存在",
            });
          await assertCompanyPayrollAdvance(db, profile, input.advanceDate);
          const [created] = await db.insert(employeePayrollAdvances).values({
            documentNo: await newBusinessDocumentNumber(db, "PA", { kind: "user", userId: admin.id }, profile.projectId, input),
            employeeProfileId: profile.id,
            laborWorkerId: profile.laborWorkerId,
            projectId: profile.projectId,
            advanceDate: new Date(`${input.advanceDate}T00:00:00Z`),
            amount: String(input.amount),
            status: input.status,
            remarks: input.remarks ?? null,
            createdBy: admin.id,
          });
          await db.insert(auditLogs).values({
            userId: admin.id,
            module: "personnel",
            action: "create_payroll_advance",
            targetType: "employee_profile",
            targetId: String(profile.id),
            summary: "新增员工工资预支记录",
          });
          return { success: true, id: created.insertId };
        });

        });
}),
    saveProfile: protectedProcedure
      .input(employeeProfileInput)
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db)
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "数据库连接暂不可用",
          });
        const normalizedPhoneNumber = input.phoneNumber
          ? input.phoneNumber.replace(/[\s\-()]/g, "")
          : input.phoneNumber;
        if (input.userId) {
          const [user] = await db
            .select({ id: users.id })
            .from(users)
            .where(eq(users.id, input.userId))
            .limit(1);
          if (!user)
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "关联的管理人员或机械操作员账号不存在",
            });
        }
        let resolvedProjectId = input.projectId ?? null;
        if (input.laborWorkerId) {
          const [worker] = await db
            .select({
              id: laborWorkers.id,
              projectId: laborWorkers.projectId,
              workerCategory: laborWorkers.workerCategory,
            })
            .from(laborWorkers)
            .where(eq(laborWorkers.id, input.laborWorkerId))
            .limit(1);
          if (!worker)
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "关联的施工队工人档案不存在",
            });
          if (worker.workerCategory !== "labor_team")
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "施工队员工只能关联类别为施工队人员的劳务实名档案",
            });
          if (input.projectId && worker.projectId !== input.projectId)
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "施工队工人的归属项目必须与劳务实名档案一致",
            });
          resolvedProjectId = worker.projectId;
        }
        if (normalizedPhoneNumber) {
          const phoneFingerprint = fingerprintSecret(normalizedPhoneNumber);
          const [duplicateWorker, duplicateProfile] = await Promise.all([
            db
              .select({ id: laborWorkers.id })
              .from(laborWorkers)
              .where(eq(laborWorkers.phoneFingerprint, phoneFingerprint))
              .limit(1),
            db
              .select({ userId: userProfiles.userId })
              .from(userProfiles)
              .where(eq(userProfiles.phoneFingerprint, phoneFingerprint))
              .limit(1),
          ]);
          if (
            (duplicateWorker[0] &&
              duplicateWorker[0].id !== input.laborWorkerId) ||
            (duplicateProfile[0] && duplicateProfile[0].userId !== input.userId)
          )
            throw new TRPCError({
              code: "CONFLICT",
              message: "该手机号已被其他员工使用，请更换手机号",
            });
        }
        if (resolvedProjectId) {
          const [project] = await db
            .select({ id: projects.id, status: projects.status })
            .from(projects)
            .where(eq(projects.id, resolvedProjectId))
            .limit(1);
          if (!project || project.status === "archived")
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "员工归属项目必须是未归档的有效项目",
            });
        }
        const [existing] = input.id
          ? await db
              .select()
              .from(employeeProfiles)
              .where(eq(employeeProfiles.id, input.id))
              .limit(1)
          : [];
        if (input.id && !existing)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "员工档案不存在",
          });
        if (existing) {
          const [sensitiveWorker] = existing.laborWorkerId
            ? await db
                .select()
                .from(laborWorkers)
                .where(eq(laborWorkers.id, existing.laborWorkerId))
                .limit(1)
            : [];
          const [sensitiveUser] = existing.userId
            ? await db
                .select()
                .from(userProfiles)
                .where(eq(userProfiles.userId, existing.userId))
                .limit(1)
            : [];
          await assertLegacyCoreEditSafe(db, "profile", existing.id, input, {
            ...existing,
            ...(sensitiveWorker ?? sensitiveUser ?? {}),
            id: existing.id,
          });
          if (
            existing.salaryBasis !== input.salaryBasis ||
            (input.baseSalary !== undefined &&
              Number(existing.baseSalary) !== Number(input.baseSalary))
          )
            throw new TRPCError({
              code: "BAD_REQUEST",
              message:
                "薪资变更必须通过统一人员档案设置生效日期，不能用今天薪资覆盖过去工资",
            });
        }
        if (input.projectId === undefined && existing && !input.laborWorkerId)
          resolvedProjectId = existing.projectId;
        const keepsExistingIdentity = Boolean(
          existing &&
            existing.userId === (input.userId ?? null) &&
            existing.laborWorkerId === (input.laborWorkerId ?? null)
        );
        // 历史导入曾遗留重复身份时，规范档案仍需可维护其岗位、状态和薪资等字段；
        // 但新建、改绑或任何身份改变继续严格拒绝占用冲突，绝不借维护入口制造新重复。
        if (!keepsExistingIdentity) {
          const occupiedProfiles = input.userId
            ? await db
                .select({ id: employeeProfiles.id })
                .from(employeeProfiles)
                .where(eq(employeeProfiles.userId, input.userId))
            : await db
                .select({ id: employeeProfiles.id })
                .from(employeeProfiles)
                .where(
                  eq(employeeProfiles.laborWorkerId, input.laborWorkerId!)
                );
          if (occupiedProfiles.some(profile => profile.id !== input.id))
            throw new TRPCError({
              code: "CONFLICT",
              message: "该人员已关联另一条员工档案，请先处理既有档案后再保存",
            });
        }
        const values = {
          userId: input.userId ?? null,
          laborWorkerId: input.laborWorkerId ?? null,
          projectId: resolvedProjectId,
          employeeType: input.employeeType,
          tradeName: input.tradeName,
          teamName: input.teamName,
          employmentStatus: input.employmentStatus,
          joinedAt:
            input.joinedAt === undefined
              ? undefined
              : input.joinedAt
                ? new Date(`${input.joinedAt}T00:00:00Z`)
                : null,
          leftAt:
            input.leftAt === undefined
              ? undefined
              : input.leftAt
                ? new Date(`${input.leftAt}T00:00:00Z`)
                : null,
          salaryBasis: input.salaryBasis,
          baseSalary:
            input.baseSalary === undefined
              ? undefined
              : input.baseSalary === null
                ? null
                : String(input.baseSalary),
          remarks: input.remarks,
        };
        if (input.id) {
          await db
            .update(employeeProfiles)
            .set(omitUnchangedLegacyFields(values))
            .where(eq(employeeProfiles.id, input.id));
        } else await db.insert(employeeProfiles).values(values);
        if (input.laborWorkerId) {
          const laborWorkerSensitiveValues = {
            ...(input.phoneNumber !== undefined
              ? {
                  phoneEncrypted: normalizedPhoneNumber
                    ? encryptSecret(normalizedPhoneNumber)
                    : null,
                  phoneFingerprint: normalizedPhoneNumber
                    ? fingerprintSecret(normalizedPhoneNumber)
                    : null,
                }
              : {}),
            ...(input.bankAccount !== undefined
              ? {
                  bankAccountEncrypted: input.bankAccount
                    ? encryptSecret(input.bankAccount)
                    : null,
                  bankName: input.bankName ?? null,
                }
              : {}),
          };
          if (Object.keys(laborWorkerSensitiveValues).length) {
            await db
              .update(laborWorkers)
              .set(laborWorkerSensitiveValues)
              .where(eq(laborWorkers.id, input.laborWorkerId));
          }
        } else if (input.userId) {
          const userProfileSensitiveValues = {
            ...(input.phoneNumber !== undefined
              ? {
                  phoneMasked: normalizedPhoneNumber || null,
                  phoneEncrypted: normalizedPhoneNumber
                    ? encryptSecret(normalizedPhoneNumber)
                    : null,
                  phoneFingerprint: normalizedPhoneNumber
                    ? fingerprintSecret(normalizedPhoneNumber)
                    : null,
                }
              : {}),
            ...(input.bankAccount !== undefined
              ? {
                  bankAccountEncrypted: input.bankAccount
                    ? encryptSecret(input.bankAccount)
                    : null,
                  bankName: input.bankName ?? null,
                }
              : {}),
          };
          if (Object.keys(userProfileSensitiveValues).length) {
            await db
              .update(userProfiles)
              .set(userProfileSensitiveValues)
              .where(eq(userProfiles.userId, input.userId));
          }
        }
        await db.insert(auditLogs).values({
          userId: admin.id,
          module: "personnel",
          action: input.id
            ? "update_employee_profile"
            : "create_employee_profile",
          targetType: "employee_profile",
          targetId: String(input.id ?? input.userId ?? input.laborWorkerId),
          summary: `${input.id ? "维护" : "新建"}${input.employeeType === "management" ? "管理人员" : input.employeeType === "operator" ? "机械操作员" : "施工队工人"}员工档案`,
        });
        return { success: true };
      }),
    uploadInsurancePolicy: protectedProcedure
      .input(employeeInsurancePolicyUploadInput)
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db)
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "数据库连接暂不可用",
          });
        const [profile] = await db
          .select({
            id: employeeProfiles.id,
            projectId: employeeProfiles.projectId,
          })
          .from(employeeProfiles)
          .where(eq(employeeProfiles.id, input.employeeProfileId))
          .limit(1);
        if (!profile)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "员工档案不存在，不能上传保单",
          });
        const [link] = await db
          .select()
          .from(personnelSourceLinks)
          .where(
            and(
              eq(personnelSourceLinks.sourceType, "profile"),
              eq(personnelSourceLinks.sourceId, profile.id)
            )
          )
          .limit(1);
        const [person] = await db
          .select()
          .from(personnelPeople)
          .where(
            link
              ? eq(personnelPeople.id, link.personId)
              : eq(personnelPeople.legacyProfileId, profile.id)
          )
          .limit(1);
        if (!person || person.projectId !== profile.projectId)
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message:
              "请在统一人员证照保险中上传加密附件；未统一或历史项目档案不支持旧上传",
          });
        const encoded = input.base64Data.includes(",")
          ? input.base64Data.slice(input.base64Data.indexOf(",") + 1)
          : input.base64Data;
        if (!/^[A-Za-z0-9+/\s]*={0,2}$/.test(encoded))
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "保单附件编码无效",
          });
        const bytes = Buffer.from(encoded.replace(/\s/g, ""), "base64");
        if (!bytes.length || bytes.length > 15 * 1024 * 1024)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "保单附件不能为空且不能超过 15MB",
          });
        try {
          assertCertificateFileSignature(bytes, input.mimeType);
        } catch {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "保单附件内容与声明格式不一致",
          });
        }
        const safeFileName =
          input.fileName
            .replace(/[^a-zA-Z0-9._\-\u4e00-\u9fa5]/g, "_")
            .slice(-160) || "insurance-policy";
        const uploaded = await uploadPersonnelDocument(
          {
            personId: person.id,
            name: "保单附件",
            documentType: "insurance",
            fileName: safeFileName,
            mimeType: input.mimeType,
            base64Data: bytes.toString("base64"),
          },
          admin.id
        );
        const [created] = await db
          .select({ evidenceId: personnelDocuments.evidenceId })
          .from(personnelDocuments)
          .where(eq(personnelDocuments.id, uploaded.id))
          .limit(1);
        await db.insert(auditLogs).values({
          userId: admin.id,
          module: "personnel",
          action: "upload_employee_insurance_policy",
          targetType: "employee_insurance_policy",
          targetId: String(profile.id),
          summary: "上传员工保单受控附件",
        });
        return {
          success: true,
          evidenceId: created?.evidenceId ?? 0,
          documentId: uploaded.id,
          fileName: safeFileName,
        };
      }),
    saveInsurance: protectedProcedure
      .input(employeeInsuranceInput)
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db)
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "数据库连接暂不可用",
          });
        return db.transaction(async tx => {
          const db = tx;
          const [existing] = input.id
            ? await db
                .select()
                .from(employeeInsurancePolicies)
                .where(eq(employeeInsurancePolicies.id, input.id))
                .limit(1)
                .for("update")
            : [];
          if (input.id && !existing)
            throw new TRPCError({
              code: "NOT_FOUND",
              message: "保单不存在，不能覆盖",
            });
          if (
            existing &&
            existing.employeeProfileId !== input.employeeProfileId
          )
            throw new TRPCError({
              code: "FORBIDDEN",
              message: "不能移动历史保单员工主体",
            });
          const [link] = await db
            .select()
            .from(personnelSourceLinks)
            .where(
              and(
                eq(personnelSourceLinks.sourceType, "profile"),
                eq(personnelSourceLinks.sourceId, input.employeeProfileId)
              )
            )
            .limit(1);
          const [unified] = await db
            .select({ id: personnelPeople.id })
            .from(personnelPeople)
            .where(eq(personnelPeople.legacyProfileId, input.employeeProfileId))
            .limit(1);
          if (link || unified)
            throw new TRPCError({
              code: "FORBIDDEN",
              message: "已统一人员请使用personnel.saveInsurance版本化入口",
            });
          const [profile] = await db
            .select({
              id: employeeProfiles.id,
              projectId: employeeProfiles.projectId,
            })
            .from(employeeProfiles)
            .where(eq(employeeProfiles.id, input.employeeProfileId))
            .limit(1);
          if (!profile)
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "请先建立有效员工档案",
            });
          const retained = <
            K extends
              | "providerName"
              | "policyReference"
              | "evidenceId"
              | "premiumAmount"
              | "coverageAmount"
              | "remarks",
          >(
            key: K
          ) =>
            input[key] === undefined ? (existing?.[key] ?? null) : input[key];
          const evidenceId = retained("evidenceId");
          if (evidenceId) {
            const [evidence] = await db
              .select({
                id: evidenceRecords.id,
                projectId: evidenceRecords.projectId,
                sourceType: evidenceRecords.sourceType,
                sourceId: evidenceRecords.sourceId,
                status: evidenceRecords.status,
              })
              .from(evidenceRecords)
              .where(eq(evidenceRecords.id, evidenceId))
              .limit(1);
            if (
              !evidence ||
              evidence.status !== "active" ||
              evidence.sourceType !== "employee_insurance_policy" ||
              evidence.sourceId !== String(profile.id) ||
              evidence.projectId !== (profile.projectId ?? null)
            ) {
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: "保单附件不存在、已失效或不属于当前员工档案",
              });
            }
          }
          const values = {
            employeeProfileId: input.employeeProfileId,
            insuranceType: input.insuranceType,
            providerName: retained("providerName"),
            policyReference: retained("policyReference"),
            evidenceId,
            premiumAmount:
              retained("premiumAmount") === null
                ? null
                : String(retained("premiumAmount")),
            coverageAmount:
              retained("coverageAmount") === null
                ? null
                : String(retained("coverageAmount")),
            purchasedAt: new Date(`${input.purchasedAt}T00:00:00Z`),
            expiresAt: new Date(`${input.expiresAt}T00:00:00Z`),
            status: input.status,
            remarks: retained("remarks"),
          };
          if (input.id)
            await db
              .update(employeeInsurancePolicies)
              .set(values)
              .where(eq(employeeInsurancePolicies.id, input.id));
          else await db.insert(employeeInsurancePolicies).values(values);
          await db.insert(auditLogs).values({
            userId: admin.id,
            module: "personnel",
            action: input.id
              ? "update_employee_insurance"
              : "create_employee_insurance",
            targetType: "employee_insurance",
            targetId: String(input.id ?? input.employeeProfileId),
            summary: `${input.id ? "维护" : "登记"}员工保险：${input.insuranceType}`,
          });
          return { success: true };
        });
      }),
  }),

  assetMaintenance: router({
    list: protectedProcedure
      .input(
        z
          .object({
            assetType: z.enum(["vehicle", "machine"]).optional(),
            projectId: z.number().int().positive().optional(),
            assetId: z.number().int().positive().optional(),
            status: z.enum(["draft", "approved", "settled", "void"]).optional(),
          })
          .optional()
      )
      .query(async ({ ctx, input }) => {
        await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db) return [];
        const predicates = [
          input?.assetType ? eq(assetMaintenanceRecords.assetType, input.assetType) : undefined,
          input?.projectId ? eq(assetMaintenanceRecords.projectId, input.projectId) : undefined,
          input?.assetId ? eq(assetMaintenanceRecords.assetId, input.assetId) : undefined,
          input?.status ? eq(assetMaintenanceRecords.status, input.status) : undefined,
        ].filter(Boolean) as Array<ReturnType<typeof eq>>;
        const rows = await db
          .select()
          .from(assetMaintenanceRecords)
          .where(predicates.length ? and(...predicates) : undefined)
          .orderBy(desc(assetMaintenanceRecords.occurredAt));
        const vehicleIds = rows.filter(row => row.assetType === "vehicle").map(row => row.assetId);
        const machineIds = rows.filter(row => row.assetType === "machine").map(row => row.assetId);
        const [vehicleRows, machineRows] = await Promise.all([
          vehicleIds.length ? db.select({ id: transportVehicles.id, name: transportVehicles.plateNo }).from(transportVehicles).where(inArray(transportVehicles.id, vehicleIds)) : [],
          machineIds.length ? db.select({ id: machines.id, name: machines.name, code: machines.code }).from(machines).where(inArray(machines.id, machineIds)) : [],
        ]);
        const vehicleById = new Map(vehicleRows.map(row => [row.id, row.name]));
        const machineById = new Map(machineRows.map(row => [row.id, row]));
        return rows.map(row => {
          const machine = row.assetType === "machine" ? machineById.get(row.assetId) : undefined;
          const assetName = row.assetType === "vehicle"
            ? vehicleById.get(row.assetId)
            : machine?.code ? `${machine.name} · ${machine.code}` : machine?.name;
          return { ...row, assetName: assetName ?? `资源 #${row.assetId}` };
        });
      }),
    summary: protectedProcedure
      .input(
        z
          .object({
            projectId: z.number().int().positive().optional(),
            assetType: z.enum(["vehicle", "machine"]).optional(),
            assetId: z.number().int().positive().optional(),
          })
          .optional()
      )
      .query(async ({ ctx, input }) => {
        await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db)
          return {
            vehicleMaintenanceAmount: 0,
            vehicleRepairAmount: 0,
            machineMaintenanceAmount: 0,
            machineRepairAmount: 0,
            machineOperatingCostAmount: 0,
            totalAmount: 0,
          };
        const records = (
          await db.select().from(assetMaintenanceRecords)
        ).filter(
          row =>
            row.status !== "void" &&
            (!input?.projectId || row.projectId === input.projectId) &&
            (!input?.assetType || row.assetType === input.assetType) &&
            (!input?.assetId || row.assetId === input.assetId)
        );
        const amountOf = (
          assetType: "vehicle" | "machine",
          costCategory: "maintenance" | "repair"
        ) =>
          records
            .filter(
              row =>
                row.assetType === assetType && row.costCategory === costCategory
            )
            .reduce((sum, row) => sum + Number(row.amount), 0);
        const machineCosts = (
          await db.select().from(machineCostRecords)
        ).filter(
          row =>
            row.status !== "void" &&
            (!input?.projectId || row.projectId === input.projectId) &&
            (!input?.assetType || input.assetType === "machine") &&
            (!input?.assetId || row.machineId === input.assetId)
        );
        const machineOperatingCostAmount = machineCosts.reduce(
          (sum, row) => sum + Number(row.amount),
          0
        );
        const vehicleMaintenanceAmount = amountOf("vehicle", "maintenance");
        const vehicleRepairAmount = amountOf("vehicle", "repair");
        const machineMaintenanceAmount = amountOf("machine", "maintenance");
        const machineRepairAmount = amountOf("machine", "repair");
        return {
          vehicleMaintenanceAmount,
          vehicleRepairAmount,
          machineMaintenanceAmount,
          machineRepairAmount,
          machineOperatingCostAmount,
          totalAmount:
            vehicleMaintenanceAmount +
            vehicleRepairAmount +
            machineMaintenanceAmount +
            machineRepairAmount +
            machineOperatingCostAmount,
        };
      }),
    save: protectedProcedure
      .input(assetMaintenanceInput)
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db)
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "数据库连接暂不可用",
          });
        return runBusinessDocumentCreation(db, { actorId: admin.id, scope: "maintenance:save", projectId: input.projectId, input , revalidate: async () => { await assertSuperAdmin(ctx); }}, async db => {
        const result = await db.transaction(async db => {
          await assertFleetDayWritable(
            db,
            input.projectId,
            new Date(input.occurredAt)
          );
          const [existingRecord] = input.id
            ? await db
                .select()
                .from(assetMaintenanceRecords)
                .where(eq(assetMaintenanceRecords.id, input.id))
                .limit(1)
                .for("update")
            : [];
          if (input.id && !existingRecord)
            throw new TRPCError({
              code: "NOT_FOUND",
              message: "维修保养记录不存在",
            });
          if (existingRecord) assertMaintenanceImmutable(existingRecord, input);
          else if (input.status === "settled")
            throw new TRPCError({
              code: "CONFLICT",
              message: "新增维修不能直接标记已结算",
            });
          const [asset] =
            input.assetType === "vehicle"
              ? await db
                  .select({
                    id: transportVehicles.id,
                    projectId: transportVehicles.projectId,
                  })
                  .from(transportVehicles)
                  .where(eq(transportVehicles.id, input.assetId))
                  .limit(1)
              : await db
                  .select({ id: machines.id, projectId: machines.projectId })
                  .from(machines)
                  .where(eq(machines.id, input.assetId))
                  .limit(1);
          if (!asset || asset.projectId !== input.projectId)
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "维修保养资源必须属于所选项目",
            });
          const values = {
            assetType: input.assetType,
            assetId: input.assetId,
            projectId: input.projectId,
            costCategory: input.costCategory,
            amount: String(input.amount),
            occurredAt: new Date(input.occurredAt),
            serviceProvider: input.serviceProvider ?? null,
            meterReading:
              input.meterReading === null || input.meterReading === undefined
                ? null
                : String(input.meterReading),
            nextDueAt: input.nextDueAt
              ? new Date(`${input.nextDueAt}T00:00:00Z`)
              : null,
            remarks: input.remarks ?? null,
            status: input.status,
          };
          let recordId = input.id ?? 0;
          if (input.id)
            await db
              .update(assetMaintenanceRecords)
              .set(values)
              .where(eq(assetMaintenanceRecords.id, input.id));
          else {
            const inserted = await db
              .insert(assetMaintenanceRecords)
              .values({ ...values, documentNo: await newBusinessDocumentNumber(db, "AM", { kind: "user", userId: admin.id }, input.projectId, input) });
            recordId = Number(
              (inserted[0] as { insertId?: number } | undefined)?.insertId ?? 0
            );
          }
          await db.insert(auditLogs).values({
            userId: admin.id,
            module: input.assetType === "vehicle" ? "transport" : "machinery",
            action: input.id
              ? "update_asset_maintenance"
              : "create_asset_maintenance",
            targetType: `${input.assetType}_maintenance`,
            targetId: String(recordId || input.assetId),
            summary: `${input.assetType === "vehicle" ? "车辆" : "机械"}${input.costCategory === "maintenance" ? "保养" : "维修"}费用：¥${input.amount}`,
          });
          return {
            success: true,
            recordId,
            assetId: input.assetId,
            projectId: input.projectId,
            assetType: input.assetType,
            costCategory: input.costCategory,
            amount: input.amount,
            occurredAt: input.occurredAt,
          };
        });
        const [vehicleAsset] =
          result.assetType === "vehicle"
            ? await db
                .select({
                  label: transportVehicles.plateNo,
                  phoneEncrypted: transportVehicles.driverPhoneEncrypted,
                })
                .from(transportVehicles)
                .where(eq(transportVehicles.id, result.assetId))
                .limit(1)
            : [];
        const [machineAsset] =
          result.assetType === "machine"
            ? await db
                .select({
                  label: machines.name,
                  code: machines.code,
                  ownerUserId: machines.ownerUserId,
                  driverPhoneEncrypted: machines.driverPhoneEncrypted,
                })
                .from(machines)
                .where(eq(machines.id, result.assetId))
                .limit(1)
            : [];
        let recipientPhoneEncrypted =
          result.assetType === "vehicle"
            ? (vehicleAsset?.phoneEncrypted ?? null)
            : (machineAsset?.driverPhoneEncrypted ?? null);
        if (result.assetType === "machine" && machineAsset?.ownerUserId) {
          const [ownerProfile] = await db
            .select({ phoneEncrypted: userProfiles.phoneEncrypted })
            .from(userProfiles)
            .where(eq(userProfiles.userId, machineAsset.ownerUserId))
            .limit(1);
          recipientPhoneEncrypted =
            ownerProfile?.phoneEncrypted ?? recipientPhoneEncrypted;
        }
        const label =
          result.assetType === "machine"
            ? `${machineAsset?.label ?? "机械"}${machineAsset?.code ? `（${machineAsset.code}）` : ""}`
            : (vehicleAsset?.label ?? "车辆");
        const eventCode =
          result.assetType === "vehicle"
            ? "vehicle_expense_recorded"
            : "machine_expense_recorded";
        void notifyOfficialAccountBusinessEventSafely({
          userId: admin.id,
          projectId: result.projectId,
          module: result.assetType === "vehicle" ? "transport" : "machinery",
          eventCode:
            result.assetType === "vehicle"
              ? "transport_vehicle_expense_recorded"
              : "machine_cost_submitted",
          targetType: `${result.assetType}_maintenance`,
          targetId: String(result.recordId || result.assetId),
          title: `${result.assetType === "vehicle" ? "车辆" : "机械"}费用已登记`,
          content: `${label}新增${result.costCategory === "maintenance" ? "保养" : "维修"}费用 ¥${Number(result.amount).toFixed(2)}，请进入系统核对。`,
          deepLink:
            result.assetType === "vehicle"
              ? "/admin/transport"
              : "/mobile/machinery",
        }).catch(() => undefined);
        void notifyAliyunSmsSafely({
          actorUserId: admin.id,
          projectId: result.projectId,
          module: result.assetType === "vehicle" ? "transport" : "machinery",
          eventCode,
          recipientPhone: recipientPhoneEncrypted
            ? decryptSecret(recipientPhoneEncrypted)
            : null,
          targetType: `${result.assetType}_maintenance`,
          targetId: String(result.recordId || result.assetId),
          templateParams: {
            vehicle: label,
            category: result.costCategory === "maintenance" ? "保养" : "维修",
            amount: Number(result.amount).toFixed(2),
            time: formatChinaSmsTime(new Date(result.occurredAt)),
          },
        }).catch(() => undefined);
        return result;

        });
}),
  }),

  /** 柴油价格、领用、运输扣款与每日汇总均由超级管理后台受控维护。 */
  diesel: router({
    listGuidelinePrices: protectedProcedure
      .input(
        z
          .object({ projectId: z.number().int().positive().optional() })
          .optional()
      )
      .query(async ({ ctx, input }) => {
        await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db) return [];
        const rows = await db
          .select()
          .from(dieselGuidelinePrices)
          .where(
            input?.projectId
              ? eq(dieselGuidelinePrices.projectId, input.projectId)
              : undefined
          )
          .orderBy(
            desc(dieselGuidelinePrices.effectiveFromAt),
            desc(dieselGuidelinePrices.effectiveFrom)
          );
        return rows;
      }),
    saveGuidelinePrice: protectedProcedure
      .input(dieselGuidelinePriceInput)
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db)
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "数据库连接暂不可用",
          });
        const [project] = await db
          .select({ id: projects.id, status: projects.status })
          .from(projects)
          .where(eq(projects.id, input.projectId))
          .limit(1);
        if (!project || project.status === "archived")
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "柴油指导价必须归属有效项目",
          });
        const values = {
          projectId: input.projectId,
          pricePerLiter: String(input.pricePerLiter),
          effectiveFrom: new Date(`${input.effectiveFrom}T00:00:00Z`),
          effectiveTo: input.effectiveTo
            ? new Date(`${input.effectiveTo}T00:00:00Z`)
            : null,
          effectiveFromAt: input.effectiveFromAt
            ? new Date(input.effectiveFromAt)
            : null,
          effectiveToAt: input.effectiveToAt
            ? new Date(input.effectiveToAt)
            : null,
          status: input.status,
          remarks: input.remarks ?? null,
          createdBy: admin.id,
        };
        const rangeFrom =
          values.effectiveFromAt ??
          new Date(`${input.effectiveFrom}T00:00:00+08:00`);
        const rangeTo =
          values.effectiveToAt ??
          (values.effectiveTo
            ? new Date(
                new Date(`${input.effectiveTo}T00:00:00+08:00`).getTime() +
                  24 * 60 * 60_000
              )
            : null);
        const existingRows = await db
          .select()
          .from(dieselGuidelinePrices)
          .where(eq(dieselGuidelinePrices.projectId, input.projectId));
        const autoClosePrevious =
          !input.id && input.status === "active" && values.effectiveFromAt;
        const previousOpenActiveRows = autoClosePrevious
          ? existingRows.filter(row => {
              if (row.status !== "active") return false;
              const range = dieselGuidelinePriceRange(row);
              return range.from < rangeFrom && !range.to;
            })
          : [];
        const overlaps = existingRows.some(row => {
          if (row.id === input.id || row.status === "disabled" || input.status === "disabled")
            return false;
          const existingRange = dieselGuidelinePriceRange(row);
          const effectiveExistingTo = previousOpenActiveRows.some(
            previous => previous.id === row.id
          )
            ? rangeFrom
            : existingRange.to;
          return (
            (!rangeTo || existingRange.from < rangeTo) &&
            (!effectiveExistingTo || rangeFrom < effectiveExistingTo)
          );
        });
        if (overlaps)
          throw new TRPCError({
            code: "CONFLICT",
            message: "同一项目的指导价生效时间区间与已有启用/草稿记录重叠，请调整时间后再保存",
          });
        await db.transaction(async tx => {
          if (previousOpenActiveRows.length > 0) {
            await Promise.all(
              previousOpenActiveRows.map(previous =>
                tx
                  .update(dieselGuidelinePrices)
                  .set({
                    effectiveTo: new Date(`${input.effectiveFrom}T00:00:00Z`),
                    effectiveToAt: rangeFrom,
                  })
                  .where(eq(dieselGuidelinePrices.id, previous.id))
              )
            );
          }
          if (input.id) {
            const [existing] = await tx
              .select({ id: dieselGuidelinePrices.id })
              .from(dieselGuidelinePrices)
              .where(eq(dieselGuidelinePrices.id, input.id))
              .limit(1);
            if (!existing)
              throw new TRPCError({
                code: "NOT_FOUND",
                message: "柴油指导价不存在",
              });
            await tx
              .update(dieselGuidelinePrices)
              .set(values)
              .where(eq(dieselGuidelinePrices.id, input.id));
          } else await tx.insert(dieselGuidelinePrices).values(values);
          await tx.insert(auditLogs).values({
            userId: admin.id,
            module: "diesel",
            action: input.id
              ? "update_guideline_price"
              : "create_guideline_price",
            targetType: "diesel_guideline_price",
            targetId: String(input.id ?? input.projectId),
            summary: `${input.id ? "维护" : "新增"}柴油指导价：¥${input.pricePerLiter}/L${previousOpenActiveRows.length > 0 ? `，自动封口 ${previousOpenActiveRows.length} 条上一期启用价格` : ""}`,
          });
        });
        return { success: true };
      }),
    getPriceAlertRule: protectedProcedure
      .input(z.object({ projectId: z.number().int().positive() }))
      .query(async ({ ctx, input }) => {
        await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db)
          return { thresholdPercent: 10, enabled: true, configured: false };
        const [rule] = await db
          .select()
          .from(dieselPriceAlertRules)
          .where(eq(dieselPriceAlertRules.projectId, input.projectId))
          .limit(1);
        return rule
          ? {
              id: rule.id,
              thresholdPercent: Number(rule.thresholdPercent),
              enabled: rule.enabled,
              configured: true,
            }
          : { thresholdPercent: 10, enabled: true, configured: false };
      }),
    savePriceAlertRule: protectedProcedure
      .input(dieselPriceAlertRuleInput)
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db)
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "数据库连接暂不可用",
          });
        const [project] = await db
          .select({ id: projects.id, status: projects.status })
          .from(projects)
          .where(eq(projects.id, input.projectId))
          .limit(1);
        if (!project || project.status === "archived")
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "柴油预警规则必须归属有效项目",
          });
        const [existing] = await db
          .select({ id: dieselPriceAlertRules.id })
          .from(dieselPriceAlertRules)
          .where(eq(dieselPriceAlertRules.projectId, input.projectId))
          .limit(1);
        const values = {
          projectId: input.projectId,
          thresholdPercent: String(input.thresholdPercent),
          enabled: input.enabled,
          createdBy: admin.id,
        };
        if (existing)
          await db
            .update(dieselPriceAlertRules)
            .set(values)
            .where(eq(dieselPriceAlertRules.id, existing.id));
        else await db.insert(dieselPriceAlertRules).values(values);
        await db.insert(auditLogs).values({
          userId: admin.id,
          module: "diesel",
          action: "save_price_alert_rule",
          targetType: "diesel_price_alert_rule",
          targetId: String(input.projectId),
          summary: `柴油现金油价预警阈值：${input.enabled ? `${input.thresholdPercent}%` : "已停用"}`,
        });
        return { success: true };
      }),
    supplierReconciliation: protectedProcedure
      .input(
        z.object({
          projectId: z.number().int().positive(),
          period: z
            .string()
            .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "期间格式应为 YYYY-MM"),
        })
      )
      .query(async ({ ctx, input }) => {
        await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db) return [];
        const [rule] = await db
          .select()
          .from(dieselPriceAlertRules)
          .where(eq(dieselPriceAlertRules.projectId, input.projectId))
          .limit(1);
        const allRows = await db
          .select()
          .from(dieselRefuelRecords)
          .orderBy(desc(dieselRefuelRecords.refueledAt));
        const rows = allRows.filter(
          row =>
            row.projectId === input.projectId &&
            row.supplyMethod === "external_station" &&
            row.status !== "void" &&
            chinaBusinessMonth(row.refueledAt) === input.period
        );
        const groups = new Map<
          string,
          {
            supplierName: string;
            recordCount: number;
            liters: number;
            amount: number;
            receiptCount: number;
            alertCount: number;
            minUnitPrice: number;
            maxUnitPrice: number;
          }
        >();
        rows.forEach(row => {
          const supplierName =
            row.stationOrSupplierName?.trim() || "未登记供应商";
          const group = groups.get(supplierName) ?? {
            supplierName,
            recordCount: 0,
            liters: 0,
            amount: 0,
            receiptCount: 0,
            alertCount: 0,
            minUnitPrice: Number(row.appliedUnitPrice),
            maxUnitPrice: Number(row.appliedUnitPrice),
          };
          const unitPrice = Number(row.appliedUnitPrice);
          group.recordCount += 1;
          group.liters += Number(row.liters);
          group.amount += Number(row.amount);
          group.receiptCount += row.receiptNo || row.evidenceId ? 1 : 0;
          group.alertCount += calculateDieselPriceAlert(row, allRows, rule)
            .isAlert
            ? 1
            : 0;
          group.minUnitPrice = Math.min(group.minUnitPrice, unitPrice);
          group.maxUnitPrice = Math.max(group.maxUnitPrice, unitPrice);
          groups.set(supplierName, group);
        });
        return Array.from(groups.values())
          .map(group => ({
            ...group,
            averageUnitPrice: group.liters
              ? Number((group.amount / group.liters).toFixed(2))
              : 0,
            priceSpread: Number(
              (group.maxUnitPrice - group.minUnitPrice).toFixed(2)
            ),
          }))
          .sort((a, b) => b.amount - a.amount);
      }),
    listRefuelRecords: protectedProcedure
      .input(
        z
          .object({
            projectId: z.number().int().positive().optional(),
            assetType: z.enum(["vehicle", "machine"]).optional(),
            assetId: z.number().int().positive().optional(),
            status: z.enum(["draft", "approved", "settled", "void"]).optional(),
            /** 保留单日参数以兼容既有调用；新界面优先使用日期区间。 */
            date: z.string().date().optional(),
            dateFrom: z.string().date().optional(),
            dateTo: z.string().date().optional(),
            month: z
              .string()
              .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "月份格式应为 YYYY-MM")
              .optional(),
            supplyMethod: z
              .enum(["project_supply", "external_station"])
              .optional(),
            plateNo: z.string().trim().max(32).optional(),
            machineName: z.string().trim().max(160).optional(),
            supplierName: z.string().trim().max(160).optional(),
          })
          .refine(
            input =>
              !input.dateFrom ||
              !input.dateTo ||
              input.dateFrom <= input.dateTo,
            { message: "加油结束日期不得早于开始日期", path: ["dateTo"] }
          )
          .optional()
      )
      .query(async ({ ctx, input }) => {
        await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db)
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "数据库连接暂不可用，柴油台账读取失败",
          });
        const dateFrom = input?.dateFrom ?? input?.date;
        const dateTo = input?.dateTo ?? input?.date;
        const plateKeyword = input?.plateNo?.trim().toUpperCase();
        const matchingVehicleIds = plateKeyword
          ? (await db.select({ id: transportVehicles.id }).from(transportVehicles).where(like(transportVehicles.plateNo, `%${plateKeyword}%`))).map(row => row.id)
          : [];
        const machineKeyword = input?.machineName?.trim().toLowerCase();
        const matchingMachineIds = machineKeyword
          ? (await db.select({ id: machines.id }).from(machines).where(or(like(machines.name, `%${machineKeyword}%`), like(machines.code, `%${machineKeyword}%`)))).map(row => row.id)
          : [];
        const supplierKeyword = input?.supplierName?.trim().toLowerCase();
        const predicates = [
          input?.projectId ? eq(dieselRefuelRecords.projectId, input.projectId) : undefined,
          input?.assetType ? eq(dieselRefuelRecords.assetType, input.assetType) : undefined,
          input?.status ? eq(dieselRefuelRecords.status, input.status) : undefined,
          input?.assetId ? (input.assetType === "machine" ? eq(dieselRefuelRecords.machineId, input.assetId) : eq(dieselRefuelRecords.vehicleId, input.assetId)) : undefined,
          input?.supplyMethod ? eq(dieselRefuelRecords.supplyMethod, input.supplyMethod) : undefined,
          plateKeyword ? and(eq(dieselRefuelRecords.assetType, "vehicle"), inArray(dieselRefuelRecords.vehicleId, matchingVehicleIds.length ? matchingVehicleIds : [-1])) : undefined,
          machineKeyword ? and(eq(dieselRefuelRecords.assetType, "machine"), inArray(dieselRefuelRecords.machineId, matchingMachineIds.length ? matchingMachineIds : [-1])) : undefined,
          supplierKeyword ? like(dieselRefuelRecords.stationOrSupplierName, `%${supplierKeyword}%`) : undefined,
        ].filter(Boolean) as Array<ReturnType<typeof eq>>;
        if (dateFrom) { const range = getChinaBusinessDateRange(dateFrom); predicates.push(gte(dieselRefuelRecords.refueledAt, range.start) as ReturnType<typeof eq>); }
        if (dateTo) { const range = getChinaBusinessDateRange(dateTo); predicates.push(lte(dieselRefuelRecords.refueledAt, new Date(range.end.getTime() - 1)) as ReturnType<typeof eq>); }
        if (input?.month) { const start = getChinaBusinessDateRange(`${input.month}-01`); const [year, month] = input.month.split("-").map(Number); const next = month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`; const end = getChinaBusinessDateRange(next); predicates.push(gte(dieselRefuelRecords.refueledAt, start.start) as ReturnType<typeof eq>, lte(dieselRefuelRecords.refueledAt, new Date(end.end.getTime() - 1)) as ReturnType<typeof eq>); }
        const rows = await db.select().from(dieselRefuelRecords).where(predicates.length ? and(...predicates) : undefined).orderBy(desc(dieselRefuelRecords.refueledAt));
        // 真实 MySQL 已在上方完成筛选；这里保留轻量业务边界复核，兼容内存测试桩、读副本延迟及历史脏数据，绝不替代 SQL 条件。
        const fromRange = dateFrom ? getChinaBusinessDateRange(dateFrom) : undefined;
        const toRange = dateTo ? getChinaBusinessDateRange(dateTo) : undefined;
        const filtered = rows.filter(row => {
          const refueledAt = new Date(row.refueledAt).getTime();
          return (!input?.projectId || row.projectId === input.projectId) &&
            (!input?.assetType || row.assetType === input.assetType) &&
            (!input?.status || row.status === input.status) &&
            (!input?.assetId || (input.assetType === "machine" ? row.machineId === input.assetId : row.vehicleId === input.assetId)) &&
            (!input?.supplyMethod || row.supplyMethod === input.supplyMethod) &&
            (!plateKeyword || (row.assetType === "vehicle" && matchingVehicleIds.includes(Number(row.vehicleId)))) &&
            (!machineKeyword || (row.assetType === "machine" && matchingMachineIds.includes(Number(row.machineId)))) &&
            (!supplierKeyword || (row.stationOrSupplierName ?? "").toLowerCase().includes(supplierKeyword)) &&
            (!fromRange || refueledAt >= fromRange.start.getTime()) &&
            (!toRange || refueledAt < toRange.end.getTime()) &&
            (!input?.month || chinaBusinessMonth(row.refueledAt) === input.month);
        });
        const [alertRule] = input?.projectId
          ? await db
              .select()
              .from(dieselPriceAlertRules)
              .where(eq(dieselPriceAlertRules.projectId, input.projectId))
              .limit(1)
          : [];
        /** 加油员固定取该条台账的真实登记人，不能拿当前查看账号冒充历史执行人。 */
        const refuelerUserIds = Array.from(
          new Set(filtered.map(row => row.createdBy).filter(Number.isInteger))
        );
        const refuelerNames = new Map(
          refuelerUserIds.length
            ? (
                await db
                  .select({ id: users.id, name: users.name })
                  .from(users)
                  .where(inArray(users.id, refuelerUserIds))
              ).map(user => [user.id, user.name?.trim() || null])
            : []
        );
        return Promise.all(
          filtered.map(async row => {
            const [asset] =
              row.assetType === "vehicle" && row.vehicleId
                ? await db
                    .select({ name: transportVehicles.plateNo })
                    .from(transportVehicles)
                    .where(eq(transportVehicles.id, row.vehicleId))
                    .limit(1)
                : row.assetType === "machine" && row.machineId
                  ? await db
                      .select({ name: machines.name, code: machines.code })
                      .from(machines)
                      .where(eq(machines.id, row.machineId))
                      .limit(1)
                  : [];
            const [trip] = row.transportTripId
              ? await db
                  .select({
                    tripNo: transportTrips.tripNo,
                    calculatedAmount: transportTrips.calculatedAmount,
                  })
                  .from(transportTrips)
                  .where(eq(transportTrips.id, row.transportTripId))
                  .limit(1)
              : [];
            const legacyMachineSource = /^DS-MC-([1-9]\d*)$/.exec(row.recordNo);
            const sourceCostId = row.machineCostSourceId ?? (legacyMachineSource ? Number(legacyMachineSource[1]) : null);
            const machineCostSourceId = sourceCostId !== null;
            const [sourceCost] =
              sourceCostId && Number.isSafeInteger(sourceCostId)
                ? await db
                    .select({
                      id: machineCostRecords.id,
                      projectId: machineCostRecords.projectId,
                      machineId: machineCostRecords.machineId,
                      costType: machineCostRecords.costType,
                      evidenceId: machineCostRecords.evidenceId,
                      dieselRefuelRecordId:
                        machineCostRecords.dieselRefuelRecordId,
                    })
                    .from(machineCostRecords)
                    .where(
                      and(
                        eq(machineCostRecords.id, sourceCostId),
                        eq(machineCostRecords.dieselRefuelRecordId, row.id)
                      )
                    )
                    .limit(1)
                : [];
            const validMachineSource = Boolean(
              sourceCost &&
                sourceCost.id === sourceCostId &&
                sourceCost.dieselRefuelRecordId === row.id &&
                sourceCost.projectId === row.projectId &&
                sourceCost.machineId === row.machineId &&
                sourceCost.costType === "fuel" &&
                sourceCost.evidenceId === row.evidenceId &&
                row.assetType === "machine"
            );
            const [evidence] = row.evidenceId
              ? await db
                  .select({
                    id: evidenceRecords.id,
                    projectId: evidenceRecords.projectId,
                    sourceType: evidenceRecords.sourceType,
                    sourceId: evidenceRecords.sourceId,
                    status: evidenceRecords.status,
                    fileName: evidenceRecords.fileName,
                    fileKey: evidenceRecords.fileKey,
                    mimeType: evidenceRecords.mimeType,
                  })
                  .from(evidenceRecords)
                  .where(
                    and(
                      eq(evidenceRecords.id, row.evidenceId),
                      eq(evidenceRecords.projectId, row.projectId),
                      sourceCostId && validMachineSource
                        ? or(
                            eq(evidenceRecords.sourceType, "diesel_receipt"),
                            and(
                              eq(evidenceRecords.sourceType, "machine_cost"),
                              eq(
                                evidenceRecords.sourceId,
                                `machine-cost-${sourceCostId}`
                              )
                            )
                          )
                        : eq(evidenceRecords.sourceType, "diesel_receipt"),
                      eq(evidenceRecords.status, "active")
                    )
                  )
                  .limit(1)
              : [];
            const receiptEvidence =
              evidence &&
              evidence.id === row.evidenceId &&
              evidence.projectId === row.projectId &&
              (evidence.sourceType === "diesel_receipt" ||
                (validMachineSource &&
                  evidence.sourceType === "machine_cost" &&
                  evidence.sourceId === `machine-cost-${sourceCostId}`)) &&
              (!sourceCostId || validMachineSource) &&
              evidence.status === "active" &&
              [
                "image/jpeg",
                "image/png",
                "image/webp",
                "image/heic",
                "image/heif",
              ].includes(evidence.mimeType ?? "")
                ? evidence
                : null;
            let receiptImageUrl: string | null = null;
            if (receiptEvidence) {
              try {
                receiptImageUrl = await storageGetSignedUrl(
                  receiptEvidence.fileKey
                );
              } catch {
                // 单张影像暂不可用不应隐藏完整柴油主账或其他有效照片。
              }
            }
            return {
              ...row,
              sourceType: machineCostSourceId
                ? ("machine_cost" as const)
                : ("diesel_refuel" as const),
              sourceLabel: machineCostSourceId ? "机械录入" : "柴油登记",
              sourceRecordId: sourceCostId,
              readOnly: machineCostSourceId || row.recordNo.startsWith("DS-MC-"),
              assetName: asset
                ? "code" in asset && asset.code
                  ? `${asset.name} · ${asset.code}`
                  : asset.name
                : "未关联资源",
              tripNo: trip?.tripNo ?? null,
              grossFreightAmount: trip?.calculatedAmount ?? null,
              refuelerName: refuelerNames.get(row.createdBy) ?? null,
              hasReceipt: Boolean(row.receiptNo?.trim() || receiptEvidence),
              formalInvoice: null,
              invoiceLinkage: "no_linkage" as const,
              receiptEvidence: receiptEvidence
                ? {
                    id: receiptEvidence.id,
                    fileName: receiptEvidence.fileName,
                    mimeType: receiptEvidence.mimeType,
                    url: receiptImageUrl,
                  }
                : null,
              receiptEvidenceSource: receiptEvidence?.sourceType ?? null,
              priceAlert: calculateDieselPriceAlert(row, rows, alertRule),
            };
          })
        );
      }),
    dailySummary: protectedProcedure
      .input(
        z.object({
          projectId: z.number().int().positive(),
          date: z.string().date(),
        })
      )
      .query(async ({ ctx, input }) => {
        await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db)
          return {
            totalLiters: 0,
            totalAmount: 0,
            projectSupplyLiters: 0,
            stationLiters: 0,
            vehicleLiters: 0,
            machineLiters: 0,
            deductibleAmount: 0,
            records: [],
          };
        const rows = (await db.select().from(dieselRefuelRecords)).filter(
          row =>
            row.projectId === input.projectId &&
            row.status !== "void" &&
            chinaBusinessDate(row.refueledAt) === input.date
        );
        const sum = (
          predicate: (row: (typeof rows)[number]) => boolean,
          field: "liters" | "amount"
        ) =>
          rows
            .filter(predicate)
            .reduce((total, row) => total + Number(row[field]), 0);
        return {
          totalLiters: sum(() => true, "liters"),
          totalAmount: sum(() => true, "amount"),
          projectSupplyLiters: sum(
            row => row.supplyMethod === "project_supply",
            "liters"
          ),
          stationLiters: sum(
            row => row.supplyMethod === "external_station",
            "liters"
          ),
          vehicleLiters: sum(row => row.assetType === "vehicle", "liters"),
          machineLiters: sum(row => row.assetType === "machine", "liters"),
          deductibleAmount: sum(row => row.deductFromFreight, "amount"),
          records: rows,
        };
      }),
    deleteRefuelRecord: protectedProcedure
      .input(z.object({
        id: z.number().int().positive(),
        projectId: z.number().int().positive(),
        expectedUpdatedAt: z.string().datetime("原记录版本时间格式错误"),
      }))
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db)
          throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "数据库连接暂不可用" });
        return deleteDieselRefuelRecord(db, input, admin.id);
      }),
    saveRefuelRecord: protectedProcedure
      .input(z.intersection(dieselRefuelInput, z.object({ documentRequestKey: z.string().trim().min(1).max(128).optional() })))
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db)
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "数据库连接暂不可用",
          });
        return runBusinessDocumentCreation(db, { actorId: admin.id, scope: "diesel:pc", projectId: input.projectId, input , revalidate: async () => { await assertSuperAdmin(ctx); }}, async db => {
        if (input.assetType === "vehicle" && !input.vehicleId)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "车辆柴油领用必须关联车辆",
          });
        if (input.assetType === "machine" && !input.machineId)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "机械柴油领用必须关联机械",
          });
        if (
          input.supplyMethod === "external_station" &&
          (!input.stationOrSupplierName?.trim() ||
            !input.actualUnitPrice ||
            input.actualUnitPrice <= 0)
        ) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "加油站加油必须填写加油站/供应商和实际单价",
          });
        }
        if (input.deductFromFreight && input.assetType !== "vehicle") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "运费扣油仅适用于车辆，机械油料不得扣减运输运费",
          });
        }
        const {
          recordId,
          amount,
          appliedUnitPrice,
          priceAlert,
          effectiveStatus,
        } = await db.transaction(async tx => {
          const locked = input.id
            ? await lockDieselRecordForCorrection(
                tx,
                { id: input.id, projectId: input.projectId, expectedUpdatedAt: input.expectedUpdatedAt },
                "edit"
              )
            : undefined;
          const existing = locked?.existing;
          const existingCost = locked?.existingCost;
          if (
            existing &&
            (existing.projectId !== input.projectId ||
              existing.assetType !== input.assetType ||
              (existing.assetType === "machine" &&
                existing.machineId !== input.machineId) ||
              (existing.assetType === "vehicle" &&
                existing.vehicleId !== input.vehicleId))
          )
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "已有柴油记录不得更换项目或车辆机械，避免破坏原费用关联",
            });
          if (!input.id && input.assetType === "machine")
            await lockMachineFuelLedger(tx, {
              machineId: input.machineId!,
              projectId: input.projectId,
            });
          if (
            input.assetType === "vehicle" &&
            (existing?.assetType === "machine" || existingCost)
          )
            throw new TRPCError({
              code: "BAD_REQUEST",
              message:
                "机械柴油记录不得改为车辆，避免遗留关联机械成本；请保留原记录并按原业务办理",
            });
          const assertRefuelWrite = (result: unknown) => {
            const header = Array.isArray(result) ? result[0] : result;
            if (
              !header ||
              typeof header !== "object" ||
              !("affectedRows" in header) ||
              Number(header.affectedRows) !== 1
            )
              throw new TRPCError({
                code: "CONFLICT",
                message:
                  "柴油记录或关联机械成本状态已变化，未覆盖写入，请刷新后重试",
              });
          };
          const [project] = await tx
            .select({ id: projects.id, status: projects.status })
            .from(projects)
            .where(eq(projects.id, input.projectId))
            .limit(1);
          if (!project || project.status === "archived")
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "柴油记录必须归属有效项目",
            });
          if (!input.id && input.status !== "void" && !input.evidenceId) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message:
                "柴油领用必须使用后置相机现场拍摄加油表照片并归档水印凭证",
            });
          }
          if (input.evidenceId) {
            const [evidence] = await tx
              .select({
                id: evidenceRecords.id,
                projectId: evidenceRecords.projectId,
                sourceType: evidenceRecords.sourceType,
                status: evidenceRecords.status,
                mimeType: evidenceRecords.mimeType,
              })
              .from(evidenceRecords)
              .where(eq(evidenceRecords.id, input.evidenceId))
              .limit(1);
            if (
              !evidence ||
              evidence.id !== input.evidenceId ||
              evidence.projectId !== input.projectId ||
              evidence.sourceType !== "diesel_receipt" ||
              evidence.status !== "active" ||
              ![
                "image/jpeg",
                "image/png",
                "image/webp",
                "image/heic",
                "image/heif",
              ].includes(evidence.mimeType ?? "")
            )
              throw new TRPCError({
                code: "BAD_REQUEST",
                message:
                  "加油表现场影像必须是归属所选项目的有效柴油水印照片凭证",
              });
          }
          if (input.assetType === "vehicle") {
            const [vehicle] = await tx
              .select({
                id: transportVehicles.id,
                projectId: transportVehicles.projectId,
              })
              .from(transportVehicles)
              .where(eq(transportVehicles.id, input.vehicleId!))
              .limit(1);
            if (!vehicle || vehicle.projectId !== input.projectId)
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: "车辆必须归属所选项目",
              });
          } else {
            const [machine] = await tx
              .select({ id: machines.id, projectId: machines.projectId })
              .from(machines)
              .where(eq(machines.id, input.machineId!))
              .limit(1);
            if (!machine || machine.projectId !== input.projectId)
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: "机械必须归属所选项目",
              });
          }
          if (input.transportTripId) {
            const [trip] = await tx
              .select({
                id: transportTrips.id,
                projectId: transportTrips.projectId,
                vehicleId: transportTrips.vehicleId,
                status: transportTrips.status,
              })
              .from(transportTrips)
              .where(eq(transportTrips.id, input.transportTripId))
              .limit(1);
            if (
              !trip ||
              trip.projectId !== input.projectId ||
              trip.vehicleId !== input.vehicleId
            )
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: "运输趟次必须属于所选项目和车辆",
              });
            if (trip.status === "settled" || trip.status === "void")
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: "已结算或已作废趟次不得新增柴油扣款",
              });
          }
          const preservePriceSnapshot = Boolean(
            existing &&
              new Date(existing.refueledAt).getTime() ===
                new Date(input.refueledAt).getTime() &&
              existing.supplyMethod === input.supplyMethod &&
              (existing.actualUnitPrice === null ? null : Number(existing.actualUnitPrice)) ===
                (input.actualUnitPrice == null ? null : input.actualUnitPrice) &&
              Number(existing.appliedUnitPrice) > 0
          );
          let appliedUnitPrice = input.actualUnitPrice ?? 0;
          if (preservePriceSnapshot) {
            appliedUnitPrice = Number(existing!.appliedUnitPrice);
          } else if (input.supplyMethod === "project_supply") {
            const prices = await tx
              .select()
              .from(dieselGuidelinePrices)
              .where(eq(dieselGuidelinePrices.projectId, input.projectId))
              .orderBy(desc(dieselGuidelinePrices.effectiveFrom));
            const activePrice = findEffectiveDieselGuidelinePrice(
              prices,
              new Date(input.refueledAt)
            );
            if (!activePrice)
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: "项目部供油前请先维护当日有效的柴油指导单价",
              });
            appliedUnitPrice = Number(activePrice.pricePerLiter);
          }
          const amount = Number((input.liters * appliedUnitPrice).toFixed(2));
          const allRefuelRows =
            input.supplyMethod === "external_station"
              ? await tx
                  .select()
                  .from(dieselRefuelRecords)
                  .orderBy(desc(dieselRefuelRecords.refueledAt))
              : [];
          const [alertRule] =
            input.supplyMethod === "external_station"
              ? await tx
                  .select()
                  .from(dieselPriceAlertRules)
                  .where(eq(dieselPriceAlertRules.projectId, input.projectId))
                  .limit(1)
              : [];
          const effectiveStatus = normalizeDieselRefuelStatus(input.status);
          if (
            !input.id &&
            input.assetType === "machine" &&
            input.supplyMethod === "project_supply"
          )
            await assertNoDuplicateMachineFuel(tx, {
              machineId: input.machineId!,
              projectId: input.projectId,
              liters: input.liters,
              refueledAt: new Date(input.refueledAt),
            });
          const evidenceId = input.evidenceId === undefined
            ? (existing?.evidenceId ?? null)
            : input.evidenceId;
          const values = {
            projectId: input.projectId,
            assetType: input.assetType,
            vehicleId:
              input.assetType === "vehicle" ? (input.vehicleId ?? null) : null,
            machineId:
              input.assetType === "machine" ? (input.machineId ?? null) : null,
            transportTripId: input.deductFromFreight
              ? null
              : (input.transportTripId ?? null),
            supplyMethod: input.supplyMethod,
            stationOrSupplierName: input.stationOrSupplierName ?? null,
            liters: String(input.liters),
            actualUnitPrice:
              input.actualUnitPrice === null ||
              input.actualUnitPrice === undefined
                ? null
                : String(input.actualUnitPrice),
            appliedUnitPrice: String(appliedUnitPrice),
            amount: String(amount),
            deductFromFreight:
              input.assetType === "vehicle" ? input.deductFromFreight : false,
            refueledAt: new Date(input.refueledAt),
            meterReading:
              input.meterReading === null || input.meterReading === undefined
                ? null
                : String(input.meterReading),
            receiptNo: input.receiptNo ?? null,
            evidenceId,
            remarks: input.remarks ?? null,
            status: effectiveStatus,
            createdBy: existing?.createdBy ?? admin.id,
            approvedBy: effectiveStatus === "approved" ? admin.id : null,
            approvedAt: effectiveStatus === "approved" ? new Date() : null,
            ...(existing ? { updatedAt: nextDieselUpdatedAt(existing) } : {}),
          };
          let recordId = input.id;
          if (existing) {
            const updated = await tx
              .update(dieselRefuelRecords)
              .set(values)
              .where(dieselCorrectionWhere(existing));
            assertRefuelWrite(updated);
          } else {
            const recordNo = await newBusinessDocumentNumber(tx, "DS", { kind: "user", userId: admin.id }, input.projectId, input);
            const created = await tx
              .insert(dieselRefuelRecords)
              .values({ ...values, recordNo });
            recordId = Number(
              (created[0] as { insertId?: number } | undefined)?.insertId ?? 0
            );
          }
          if (!recordId || !Number.isSafeInteger(recordId))
            throw new TRPCError({
              code: "INTERNAL_SERVER_ERROR",
              message: "柴油记录保存后无法确认编号",
            });
          const alertCandidate: DieselRefuelRow = {
            machineCostSourceId: existing?.machineCostSourceId ?? null,
            ...values,
            id: recordId,
            recordNo: `DS${recordId}`,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          const priceAlert =
            input.supplyMethod === "external_station"
              ? calculateDieselPriceAlert(
                  alertCandidate,
                  allRefuelRows,
                  alertRule
                )
              : calculateDieselPriceAlert(alertCandidate, [], null);
          if (input.assetType === "machine") {
            const costValues = {
              machineId: input.machineId!,
              projectId: input.projectId,
              costType: "fuel" as const,
              quantity: String(input.liters),
              unitPrice: String(appliedUnitPrice),
              amount: String(amount),
              dieselRefuelRecordId: recordId,
              occurredAt: new Date(input.refueledAt),
              evidenceId,
              status:
                effectiveStatus === "void"
                  ? ("void" as const)
                  : ("approved" as const),
            };
            let costId = existingCost?.id;
            if (existingCost) {
              const updated = await tx
                .update(machineCostRecords)
                .set(costValues)
                .where(dieselCostCorrectionWhere(existingCost, recordId));
              assertRefuelWrite(updated);
            } else if (effectiveStatus !== "void") {
              const created = await tx
                .insert(machineCostRecords)
                .values({ ...costValues, documentNo: await newBusinessDocumentNumber(tx, "MC", { kind: "user", userId: admin.id }, input.projectId, input) });
              costId = Number(
                (created[0] as { insertId?: number } | undefined)?.insertId ?? 0
              );
              if (!costId || !Number.isSafeInteger(costId))
                throw new TRPCError({
                  code: "INTERNAL_SERVER_ERROR",
                  message: "机械柴油成本保存后无法确认编号",
                });
            }
            if (costId)
              await tx.insert(auditLogs).values({
                userId: admin.id,
                module: "machinery",
                action: existingCost
                  ? "update_diesel_cost"
                  : "create_diesel_cost",
                targetType: "machine_cost",
                targetId: String(costId),
                summary: `柴油台账 #${recordId} 同步机械油料成本：¥${amount}，${costValues.status === "void" ? "已作废" : "已记账"}`,
                ...(existingCost ? {
                  beforeJson: JSON.stringify(existingCost),
                  afterJson: JSON.stringify({ ...existingCost, ...costValues }),
                } : {}),
              });
          }
          await tx.insert(auditLogs).values({
            userId: admin.id,
            module: "diesel",
            action: input.id ? "update_refuel" : "create_refuel",
            targetType: "diesel_refuel",
            targetId: String(recordId),
            summary: `${input.assetType === "vehicle" ? "车辆" : "机械"}${input.supplyMethod === "project_supply" ? "项目部供油" : "加油站加油"}：${input.liters}L，¥${amount}${effectiveStatus === "void" ? "，已作废" : "，直接记账生效"}${input.deductFromFreight ? "，结算扣油" : ""}`,
            ...(existing ? {
              beforeJson: JSON.stringify(existing),
              afterJson: JSON.stringify({ ...existing, ...values }),
            } : {}),
          });
          if (priceAlert.isAlert)
            await tx.insert(auditLogs).values({
              userId: admin.id,
              module: "diesel",
              action: "price_alert",
              targetType: "diesel_refuel",
              targetId: String(recordId),
              summary: `现金柴油价格异常：¥${appliedUnitPrice}/L，相对${input.stationOrSupplierName}上一笔 ¥${priceAlert.referenceUnitPrice}/L 波动 ${priceAlert.deviationPercent}%（阈值 ${priceAlert.thresholdPercent}%）`,
            });
          return {
            recordId,
            amount,
            appliedUnitPrice,
            priceAlert,
            effectiveStatus,
          };
        });
        void notifyOfficialAccountBusinessEventSafely({
          userId: admin.id,
          projectId: input.projectId,
          module: "diesel",
          eventCode:
            effectiveStatus === "void"
              ? "diesel_refuel_voided"
              : input.id
                ? "diesel_refuel_updated"
                : "diesel_refuel_recorded",
          targetType: "diesel_refuel",
          targetId: String(recordId),
          title:
            effectiveStatus === "void"
              ? "柴油领用已作废"
              : input.id
                ? "柴油领用已更新"
                : "柴油领用已直接记账",
          content: "一笔柴油领用记录已处理，请进入系统查看受控台账与原始凭证。",
          deepLink: "/admin/diesel",
        }).catch(() => undefined);
        if (
          input.assetType === "vehicle" &&
          input.vehicleId &&
          input.deductFromFreight
        ) {
          void sendOfficialAccountDriverNotification({
            vehicleId: input.vehicleId,
            projectId: input.projectId,
            module: "diesel",
            eventCode:
              effectiveStatus === "void"
                ? "diesel_refuel_voided"
                : input.id
                  ? "diesel_refuel_updated"
                  : "diesel_refuel_recorded",
            idempotencyKey: `driver:diesel:${effectiveStatus}:${recordId}:${input.vehicleId}`,
            title:
              effectiveStatus === "void"
                ? "车辆柴油扣款已作废"
                : "车辆柴油扣款已登记",
            content: `本车柴油 ${Number(input.liters).toFixed(2)}L，金额 ¥${amount.toFixed(2)}${effectiveStatus === "void" ? "已作废" : "将按规则进入运费扣款或结算核对"}。`,
            deepLink: "/api/official-account/driver-portal/start",
          }).catch(() => undefined);
        }
        if (
          !input.id &&
          effectiveStatus === "approved" &&
          (input.vehicleId || input.machineId)
        ) {
          const [vehicle] =
            input.assetType === "vehicle"
              ? await db
                  .select({
                    label: transportVehicles.plateNo,
                    recipientPhoneEncrypted:
                      transportVehicles.driverPhoneEncrypted,
                  })
                  .from(transportVehicles)
                  .where(eq(transportVehicles.id, input.vehicleId!))
                  .limit(1)
              : [];
          const [machine] =
            input.assetType === "machine"
              ? await db
                  .select({
                    label: machines.name,
                    code: machines.code,
                    ownerUserId: machines.ownerUserId,
                    driverPhoneEncrypted: machines.driverPhoneEncrypted,
                  })
                  .from(machines)
                  .where(eq(machines.id, input.machineId!))
                  .limit(1)
              : [];
          let recipientPhoneEncrypted =
            vehicle?.recipientPhoneEncrypted ??
            machine?.driverPhoneEncrypted ??
            null;
          if (input.assetType === "machine" && machine?.ownerUserId) {
            const [ownerProfile] = await db
              .select({ phoneEncrypted: userProfiles.phoneEncrypted })
              .from(userProfiles)
              .where(eq(userProfiles.userId, machine.ownerUserId))
              .limit(1);
            recipientPhoneEncrypted =
              ownerProfile?.phoneEncrypted ?? recipientPhoneEncrypted;
          }
          void notifyAliyunSmsSafely({
            actorUserId: admin.id,
            projectId: input.projectId,
            module: input.assetType === "machine" ? "machinery" : "diesel",
            eventCode:
              input.assetType === "machine"
                ? "machine_refuel_completed"
                : "diesel_refuel_completed",
            recipientPhone: recipientPhoneEncrypted
              ? decryptSecret(recipientPhoneEncrypted)
              : null,
            targetType: "diesel_refuel",
            targetId: String(recordId),
            templateParams: {
              vehicle: machine
                ? `${machine.label}${machine.code ? `（${machine.code}）` : ""}`
                : (vehicle?.label ?? "车辆"),
              quantity: Number(input.liters).toFixed(2),
              amount: amount.toFixed(2),
              time: formatChinaSmsTime(new Date(input.refueledAt)),
            },
          });
        }
        if (priceAlert.isAlert) {
          void notifyOfficialAccountBusinessEventSafely({
            userId: admin.id,
            projectId: input.projectId,
            module: "diesel",
            eventCode: "diesel_price_alert",
            targetType: "diesel_refuel",
            targetId: String(recordId),
            title: "柴油现金价格异常待核验",
            content:
              "一笔柴油领用触发价格异常规则，请进入系统核对供油记录、票据与供应商对账。",
            deepLink: "/admin/diesel",
          }).catch(() => undefined);
        }
        return {
          success: true,
          id: recordId,
          amount,
          appliedUnitPrice,
          priceAlert,
        };

        });
}),
  }),

  vehicle: router({
    /** 超级管理员从唯一的运输车辆台账读取全局资源，理论方量始终由货厢参数实时计算。 */
    list: protectedProcedure.query(async ({ ctx }) => {
      await assertSuperAdmin(ctx);
      const db = await getDb();
      if (!db) return [];
      const rows = await db
        .select()
        .from(transportVehicles)
        .orderBy(desc(transportVehicles.updatedAt));
      const driverBindings = rows.length
        ? await db
            .select({
              id: officialAccountDriverBindings.id,
              vehicleId: officialAccountDriverBindings.vehicleId,
              status: officialAccountDriverBindings.status,
              boundAt: officialAccountDriverBindings.boundAt,
              lastVerifiedAt: officialAccountDriverBindings.lastVerifiedAt,
              lastFailureAt: officialAccountDriverBindings.lastFailureAt,
              failureCount: officialAccountDriverBindings.failureCount,
            })
            .from(officialAccountDriverBindings)
            .where(eq(officialAccountDriverBindings.status, "active"))
        : [];
      const classifications = rows.length
        ? await db
            .select({
              vehicleId: vehicleFleetProfiles.vehicleId,
              settlementMode: vehicleFleetProfiles.settlementMode,
              propertyType: vehicleFleetProfiles.propertyType,
              purpose: vehicleFleetProfiles.purpose,
            })
            .from(vehicleFleetProfiles)
        : [];
      const classificationsByVehicle = new Map(
        classifications.map(row => [row.vehicleId, row])
      );
      const driverBindingByVehicle = new Map(
        driverBindings.map(binding => [binding.vehicleId, binding])
      );
      return Promise.all(
        rows.map(async vehicle => {
          const rules =
            vehicle.ownership === "leased"
              ? await db
                  .select()
                  .from(transportVehicleLeaseRules)
                  .where(eq(transportVehicleLeaseRules.vehicleId, vehicle.id))
                  .orderBy(desc(transportVehicleLeaseRules.updatedAt))
              : [];
          const activeRule = rules.find(
            rule =>
              rule.projectId === vehicle.projectId && rule.status === "active"
          );
          return {
            ...vehicle,
            profile: classificationsByVehicle.get(vehicle.id) ?? null,
            theoreticalVolumeCubicMeters: calculateVehicleRegistryVolume(
              vehicle.vehicleType,
              Number(vehicle.boxLengthMeters),
              Number(vehicle.boxWidthMeters),
              Number(vehicle.boxHeightMeters),
              Number(vehicle.loadFactor)
            ),
            leaseTerms: activeRule
              ? {
                  billingType: activeRule.billingType,
                  rate: activeRule.rate,
                  effectiveFrom: activeRule.effectiveFrom,
                  effectiveTo: activeRule.effectiveTo,
                }
              : null,
            driverWechatBinding: driverBindingByVehicle.get(vehicle.id) ?? null,
          };
        })
      );
    }),
    save: protectedProcedure
      .input(vehicleManagementInput)
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db)
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "数据库连接暂不可用",
          });

        return db.transaction(async db => {
          await assertFleetDayWritable(db, input.projectId, new Date());
          const [project] = await db
            .select({ id: projects.id, status: projects.status })
            .from(projects)
            .where(eq(projects.id, input.projectId))
            .limit(1);
          if (!project || project.status === "archived") {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "车辆必须归属未归档的有效项目节点",
            });
          }
          if (input.organizationId) {
            const [organization] = await db
              .select({ id: organizations.id, status: organizations.status })
              .from(organizations)
              .where(eq(organizations.id, input.organizationId))
              .limit(1);
            if (!organization || organization.status !== "active") {
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: "车辆所属单位必须是已启用的组织节点",
              });
            }
          }
          if (input.driverUserId) {
            const [driver] = await db
              .select({ id: users.id })
              .from(users)
              .where(eq(users.id, input.driverUserId))
              .limit(1);
            if (!driver)
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: "请选择已存在的司机账号",
              });
          }
          const plateMatches = await db
            .select({ id: transportVehicles.id })
            .from(transportVehicles)
            .where(eq(transportVehicles.plateNo, input.plateNo));
          if (plateMatches.some(vehicle => vehicle.id !== input.id)) {
            throw new TRPCError({
              code: "CONFLICT",
              message: "该车牌已存在，不能重复建档",
            });
          }

          let existing: typeof transportVehicles.$inferSelect | undefined;
          if (input.id) {
            [existing] = await db
              .select()
              .from(transportVehicles)
              .where(eq(transportVehicles.id, input.id))
              .limit(1)
              .for("update");
            if (!existing)
              throw new TRPCError({
                code: "NOT_FOUND",
                message: "运输车辆不存在",
              });
            const [profile] = await db
              .select()
              .from(vehicleFleetProfiles)
              .where(eq(vehicleFleetProfiles.vehicleId, existing.id))
              .limit(1)
              .for("update");
            if (profile?.archived)
              throw new TRPCError({
                code: "CONFLICT",
                message: "车辆已归档，请保留原档案，不可重新覆盖",
              });
            if (
              input.fleetVersion !== undefined &&
              input.fleetVersion !== (profile?.version ?? 0)
            )
              throw new TRPCError({
                code: "CONFLICT",
                message: "车辆资料已被其他人员更新，请刷新后重新维护",
              });
            if (profile)
              await db
                .update(vehicleFleetProfiles)
                .set({ version: profile.version + 1, updatedBy: admin.id })
                .where(eq(vehicleFleetProfiles.vehicleId, existing.id));
            if (
              input.projectId !== existing.projectId ||
              input.ownership !== existing.ownership ||
              (input.driverPersonId !== undefined &&
                input.driverPersonId !== existing.driverPersonId) ||
              (input.driverUserId !== undefined &&
                input.driverUserId !== existing.driverUserId)
            )
              throw new TRPCError({
                code: "CONFLICT",
                message:
                  "历史车辆项目、产权或司机责任不能覆盖；请在行业档案维护产权，在司机交接办理责任变更",
              });
            if (input.status === "disabled" && existing.status !== "disabled") {
              const openTrips = await db
                .select({
                  id: transportTrips.id,
                  status: transportTrips.status,
                })
                .from(transportTrips)
                .where(eq(transportTrips.vehicleId, input.id));
              if (
                openTrips.some(trip =>
                  ["draft", "submitted", "verified"].includes(trip.status)
                )
              ) {
                throw new TRPCError({
                  code: "BAD_REQUEST",
                  message:
                    "车辆存在未结算趟次，不能直接停用；请先完成或作废相关趟次",
                });
              }
            }
          }

          const targetPersonId =
            input.driverPersonId === undefined
              ? (existing?.driverPersonId ?? null)
              : input.driverPersonId;
          if (targetPersonId)
            await resolveResourcePerson(db, {
              personId: targetPersonId,
              assetType: "vehicle",
              projectId: input.projectId,
              previousUserId: existing?.driverUserId ?? null,
              requestedUserId: input.driverUserId,
            });
          const values = {
            projectId: input.projectId,
            organizationId: input.organizationId ?? null,
            plateNo: input.plateNo,
            vehicleType: input.vehicleType,
            ownership: input.ownership,
            ownerName: input.ownerName ?? null,
            driverUserId:
              targetPersonId !== null || existing?.driverPersonId
                ? (existing?.driverUserId ?? null)
                : input.driverUserId === undefined
                  ? (existing?.driverUserId ?? null)
                  : input.driverUserId,
            driverName:
              input.driverName === undefined || input.driverName === ""
                ? (existing?.driverName ?? null)
                : input.driverName,
            driverPhoneEncrypted:
              input.driverPhone === undefined || input.driverPhone === ""
                ? (existing?.driverPhoneEncrypted ?? null)
                : input.driverPhone
                  ? encryptSecret(input.driverPhone)
                  : null,
            driverPhoneMasked:
              input.driverPhone === undefined || input.driverPhone === ""
                ? (existing?.driverPhoneMasked ?? null)
                : input.driverPhone
                  ? input.driverPhone
                  : null,
            boxLengthMeters: String(input.boxLengthMeters),
            boxWidthMeters: String(input.boxWidthMeters),
            boxHeightMeters: String(input.boxHeightMeters),
            loadFactor: String(input.loadFactor),
            payloadTons:
              input.payloadTons === null || input.payloadTons === undefined
                ? null
                : String(input.payloadTons),
            fuelTankCapacityLiters:
              input.fuelTankCapacityLiters === null ||
              input.fuelTankCapacityLiters === undefined
                ? null
                : String(input.fuelTankCapacityLiters),
            status: input.status,
          };
          let vehicleId = input.id;
          if (existing)
            await db
              .update(transportVehicles)
              .set(values)
              .where(eq(transportVehicles.id, existing.id));
          else {
            await db.insert(transportVehicles).values(values);
            const [created] = await db
              .select({ id: transportVehicles.id })
              .from(transportVehicles)
              .where(eq(transportVehicles.plateNo, input.plateNo))
              .limit(1);
            if (!created)
              throw new TRPCError({
                code: "INTERNAL_SERVER_ERROR",
                message: "车辆台账保存后未找到记录",
              });
            vehicleId = created.id;
            const [newVehicle] = await db
              .select()
              .from(transportVehicles)
              .where(eq(transportVehicles.id, vehicleId))
              .limit(1);
            await db.insert(vehicleFleetProfiles).values({
              ...initialFleetProfile(newVehicle, admin.id),
              projectStatus: "pending",
              dispatchStatus: "paused",
            });
          }
          if (!vehicleId)
            throw new TRPCError({
              code: "INTERNAL_SERVER_ERROR",
              message: "车辆台账标识无效",
            });
          if (targetPersonId !== null || existing?.driverPersonId)
            await saveResourceBinding(db, {
              personId: targetPersonId,
              assetType: "vehicle",
              assetId: vehicleId,
              projectId: input.projectId,
              actorUserId: admin.id,
              effectiveFrom: chinaBusinessDate(new Date()),
              requestedUserId: input.driverUserId,
            });
          const existingRules = await db
            .select()
            .from(transportVehicleLeaseRules)
            .where(eq(transportVehicleLeaseRules.vehicleId, vehicleId))
            .orderBy(desc(transportVehicleLeaseRules.updatedAt));
          const activeRule = existingRules.find(
            rule =>
              rule.projectId === input.projectId && rule.status === "active"
          );
          if (existing) {
            if (
              input.leaseTerms &&
              (!activeRule ||
                input.leaseTerms.billingType !== activeRule.billingType ||
                Number(input.leaseTerms.rate) !== Number(activeRule.rate) ||
                input.leaseTerms.effectiveFrom !==
                  activeRule.effectiveFrom.toISOString().slice(0, 10) ||
                (input.leaseTerms.effectiveTo ?? null) !==
                  (activeRule.effectiveTo?.toISOString().slice(0, 10) ?? null))
            )
              throw new TRPCError({
                code: "CONFLICT",
                message: "历史租赁条款不能直接覆盖，请新增不重叠生效版本",
              });
          } else {
            if (input.ownership === "leased" && input.leaseTerms) {
              const leaseValues = {
                vehicleId,
                projectId: input.projectId,
                billingType: input.leaseTerms.billingType,
                rate: String(input.leaseTerms.rate),
                effectiveFrom: new Date(
                  `${input.leaseTerms.effectiveFrom}T00:00:00Z`
                ),
                effectiveTo: input.leaseTerms.effectiveTo
                  ? new Date(`${input.leaseTerms.effectiveTo}T00:00:00Z`)
                  : null,
                status: "active" as const,
              };
              if (activeRule)
                await db
                  .update(transportVehicleLeaseRules)
                  .set(leaseValues)
                  .where(eq(transportVehicleLeaseRules.id, activeRule.id));
              else
                await db.insert(transportVehicleLeaseRules).values(leaseValues);
            } else if (activeRule) {
              await db
                .update(transportVehicleLeaseRules)
                .set({ status: "disabled" })
                .where(eq(transportVehicleLeaseRules.id, activeRule.id));
            }
          }
          await db.insert(auditLogs).values({
            userId: admin.id,
            module: "transport",
            action: input.id ? "admin_update_vehicle" : "admin_create_vehicle",
            targetType: "transport_vehicle",
            targetId: String(vehicleId),
            summary: `${input.id ? "维护" : "新建"}车辆台账：${input.plateNo}${input.ownership === "leased" ? "，已维护外租租金与租期" : input.ownership === "trip_settlement" ? "，渣土车按趟结算且不计租金" : ""}`,
          });
          return {
            success: true,
            vehicleId,
            theoreticalVolumeCubicMeters: calculateVehicleRegistryVolume(
              input.vehicleType,
              input.boxLengthMeters,
              input.boxWidthMeters,
              input.boxHeightMeters,
              input.loadFactor
            ),
          };
        });
      }),
    revokeDriverWechatBinding: protectedProcedure
      .input(z.object({ vehicleId: z.number().int().positive() }))
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db)
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "数据库连接暂不可用",
          });
        const [vehicle] = await db
          .select({ id: transportVehicles.id })
          .from(transportVehicles)
          .where(eq(transportVehicles.id, input.vehicleId))
          .limit(1);
        if (!vehicle)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "车辆不存在或已删除",
          });
        return revokeOfficialAccountDriverVehicleBinding({
          vehicleId: input.vehicleId,
          operatorUserId: admin.id,
        });
      }),
  }),

  role: router({
    list: protectedProcedure.query(async ({ ctx }) => {
      await assertSuperAdmin(ctx);
      const db = await getDb();
      if (!db) return [];
      await ensureFoundationData(db);
      return db
        .select()
        .from(systemRoles)
        .orderBy(systemRoles.category, systemRoles.code);
    }),
    /** 简洁授权页只消费此受控岗位目录；实际角色状态与主键仍以系统角色表为准。 */
    templates: protectedProcedure.query(async ({ ctx }) => {
      await assertSuperAdmin(ctx);
      const db = await getDb();
      if (!db) return [];
      await ensureFoundationData(db);
      const roles = await db
        .select({
          id: systemRoles.id,
          code: systemRoles.code,
          status: systemRoles.status,
        })
        .from(systemRoles);
      const roleByCode = new Map(roles.map(role => [role.code, role]));
      return INDUSTRY_ROLE_TEMPLATES.map(template => {
        const role = roleByCode.get(template.code);
        return {
          ...template,
          roleId: role?.id ?? null,
          roleStatus: role?.status ?? "disabled",
          available: Boolean(role && role.status === "active"),
        };
      });
    }),
    save: protectedProcedure
      .input(roleInput)
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db) throw new Error("数据库连接暂不可用");
        const values = { ...input, description: input.description ?? null };
        if (input.id)
          await db
            .update(systemRoles)
            .set(values)
            .where(eq(systemRoles.id, input.id));
        else
          await db.insert(systemRoles).values({ ...values, isSystem: false });
        await db.insert(auditLogs).values({
          userId: admin.id,
          module: "role",
          action: input.id ? "update" : "create",
          targetType: "role",
          targetId: String(input.id ?? input.code),
          summary: `维护角色：${input.name}`,
        });
        return { success: true };
      }),
    permissions: protectedProcedure.query(async ({ ctx }) => {
      await assertSuperAdmin(ctx);
      const db = await getDb();
      if (!db) return [];
      await ensureFoundationData(db);
      return db
        .select()
        .from(systemPermissions)
        .orderBy(systemPermissions.module, systemPermissions.code);
    }),
    /** 返回某角色已配置的权限标识，供后台权限矩阵编辑器进行回显。 */
    permissionIds: protectedProcedure
      .input(z.object({ roleId: z.number().int().positive() }))
      .query(async ({ ctx, input }) => {
        await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db) return [];
        const rows = await db
          .select({ permissionId: rolePermissions.permissionId })
          .from(rolePermissions)
          .where(eq(rolePermissions.roleId, input.roleId));
        return rows.map(row => row.permissionId);
      }),
    setPermissions: protectedProcedure
      .input(
        z.object({
          roleId: z.number().int().positive(),
          permissionIds: z.array(z.number().int().positive()),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db) throw new Error("数据库连接暂不可用");
        const [roleRows, permissionRows] = await Promise.all([
          db
            .select({ id: systemRoles.id, name: systemRoles.name })
            .from(systemRoles)
            .where(eq(systemRoles.id, input.roleId))
            .limit(1),
          db.select({ id: systemPermissions.id }).from(systemPermissions),
        ]);
        if (!roleRows[0])
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "角色不存在或已被删除",
          });
        const uniquePermissionIds = Array.from(new Set(input.permissionIds));
        const validPermissionIds = new Set(
          permissionRows.map(permission => permission.id)
        );
        if (
          uniquePermissionIds.some(
            permissionId => !validPermissionIds.has(permissionId)
          )
        ) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "权限配置中包含无效权限点，请刷新后重新设置",
          });
        }
        await db
          .delete(rolePermissions)
          .where(eq(rolePermissions.roleId, input.roleId));
        if (uniquePermissionIds.length > 0) {
          await db.insert(rolePermissions).values(
            uniquePermissionIds.map(permissionId => ({
              roleId: input.roleId,
              permissionId,
            }))
          );
        }
        await db.insert(auditLogs).values({
          userId: admin.id,
          module: "role",
          action: "assign_permissions",
          targetType: "role",
          targetId: String(input.roleId),
          summary: `更新角色“${roleRows[0].name}”的详细操作权限，共 ${uniquePermissionIds.length} 项`,
        });
        dispatchOfficialAccountSecurityNotification({
          userId: admin.id,
          module: "security",
          eventCode: "role_permissions_updated",
          targetType: "role",
          targetId: String(input.roleId),
          title: "角色权限集合已更新",
          deepLink: "/admin/permission",
        });
        return { success: true };
      }),
  }),

  /**
   * 所有配置型主数据统一从此入口删除。任何仍被组织层级、人员、授权或业务单据引用的对象均不可物理删除，
   * 管理员应改为停用或归档；角色授权仅撤销以确保历史责任可追溯。
   */
  masterData: router({
    deletionImpact: protectedProcedure
      .input(z.object({ resource: z.enum(["project", "organization"]), id: z.number().int().positive() }))
      .query(async ({ ctx, input }) => {
        await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "数据库连接暂不可用" });
        return previewIdentityDeletion(db, input.resource, input.id);
      }),
    remove: protectedProcedure
      .input(masterDataRemoveInput)
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db) throw new Error("数据库连接暂不可用");

        if (input.resource === "organization") {
          return refuseUnsafeIdentityDeletion(db, "organization", input.id);
        }

        if (input.resource === "position") {
          const [existing] = await db
            .select({ id: positions.id, name: positions.name })
            .from(positions)
            .where(eq(positions.id, input.id))
            .limit(1);
          if (!existing)
            throw new TRPCError({
              code: "NOT_FOUND",
              message: "岗位不存在或已删除",
            });
          const profiles = await db
            .select({ id: userProfiles.id })
            .from(userProfiles)
            .where(eq(userProfiles.positionId, input.id))
            .limit(1);
          if (profiles.length > 0)
            throw new TRPCError({
              code: "BAD_REQUEST",
              message:
                "该岗位仍被人员档案引用，不能删除；请先调整人员岗位或将岗位停用",
            });
          await db.delete(positions).where(eq(positions.id, input.id));
          await db.insert(auditLogs).values({
            userId: admin.id,
            module: "position",
            action: "delete",
            targetType: "position",
            targetId: String(input.id),
            summary: `删除未被引用的岗位：${existing.name}`,
          });
          return { success: true, operation: "deleted" as const };
        }

        if (input.resource === "project") {
          return refuseUnsafeIdentityDeletion(db, "project", input.id);
        }

        if (input.resource === "vehicle") {
          const [existing] = await db
            .select({
              id: transportVehicles.id,
              plateNo: transportVehicles.plateNo,
            })
            .from(transportVehicles)
            .where(eq(transportVehicles.id, input.id))
            .limit(1);
          if (!existing)
            throw new TRPCError({
              code: "NOT_FOUND",
              message: "车辆不存在或已删除",
            });
          const dependencies = await vehicleDependencies(db, input.id);
          if (Object.values(dependencies).some(n => n > 0))
            throw new TRPCError({
              code: "CONFLICT",
              message:
                "车辆存在业务、证照或责任历史，不能直接删除；请办理退场归档",
            });
          const trips = await db
            .select({ id: transportTrips.id })
            .from(transportTrips)
            .where(eq(transportTrips.vehicleId, input.id))
            .limit(1);
          if (trips.length > 0)
            throw new TRPCError({
              code: "BAD_REQUEST",
              message:
                "该车辆已有运输趟次记录，不能删除；请改为停用以保留运输责任链",
            });
          await db
            .delete(transportVehicles)
            .where(eq(transportVehicles.id, input.id));
          await db.insert(auditLogs).values({
            userId: admin.id,
            module: "transport",
            action: "delete_vehicle",
            targetType: "transport_vehicle",
            targetId: String(input.id),
            summary: `删除未被引用的车辆台账：${existing.plateNo}`,
          });
          return { success: true, operation: "deleted" as const };
        }

        if (input.resource === "role") {
          const [existing] = await db
            .select({
              id: systemRoles.id,
              name: systemRoles.name,
              isSystem: systemRoles.isSystem,
            })
            .from(systemRoles)
            .where(eq(systemRoles.id, input.id))
            .limit(1);
          if (!existing)
            throw new TRPCError({
              code: "NOT_FOUND",
              message: "角色不存在或已删除",
            });
          if (existing.isSystem)
            throw new TRPCError({
              code: "FORBIDDEN",
              message: "系统内置角色不可删除；如需停止使用，请在角色维护中停用",
            });
          const assignments = await db
            .select({ id: userRoleAssignments.id })
            .from(userRoleAssignments)
            .where(eq(userRoleAssignments.roleId, input.id))
            .limit(1);
          if (assignments.length > 0)
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "该角色已有授权历史，不能删除；请停用角色并撤销现有授权",
            });
          await db
            .delete(rolePermissions)
            .where(eq(rolePermissions.roleId, input.id));
          await db.delete(systemRoles).where(eq(systemRoles.id, input.id));
          await db.insert(auditLogs).values({
            userId: admin.id,
            module: "role",
            action: "delete",
            targetType: "role",
            targetId: String(input.id),
            summary: `删除未被授权的自定义角色：${existing.name}`,
          });
          return { success: true, operation: "deleted" as const };
        }

        if (input.resource === "department_scope") {
          return revokeBusinessScope(db, admin.id, input.id, input.reason);
        }

        const [existing] = await db
          .select({
            id: userRoleAssignments.id,
            userId: userRoleAssignments.userId,
            roleId: userRoleAssignments.roleId,
            status: userRoleAssignments.status,
          })
          .from(userRoleAssignments)
          .where(eq(userRoleAssignments.id, input.id))
          .limit(1);
        if (!existing)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "角色授权不存在或已撤销",
          });
        if (existing.status !== "revoked")
          await db
            .update(userRoleAssignments)
            .set({ status: "revoked", grantedBy: admin.id })
            .where(eq(userRoleAssignments.id, input.id));
        await db.insert(auditLogs).values({
          userId: admin.id,
          module: "permission",
          action: "revoke_assignment",
          targetType: "user_role_assignment",
          targetId: String(existing.id),
          summary: `撤销用户 #${existing.userId} 的角色授权 #${existing.roleId}`,
        });
        return { success: true, operation: "revoked" as const };
      }),
  }),

  personnel: router({
    listUsers: protectedProcedure.query(async ({ ctx }) => {
      await assertSuperAdmin(ctx);
      return listLoginUsers();
    }),
    listAssignments: protectedProcedure.query(async ({ ctx }) => {
      await assertSuperAdmin(ctx);
      const db = await getDb();
      if (!db) return [];
      return db
        .select({
          id: userRoleAssignments.id,
          userId: userRoleAssignments.userId,
          roleId: userRoleAssignments.roleId,
          organizationId: userRoleAssignments.organizationId,
          projectId: userRoleAssignments.projectId,
          validFrom: userRoleAssignments.validFrom,
          validTo: userRoleAssignments.validTo,
          status: userRoleAssignments.status,
          grantedBy: userRoleAssignments.grantedBy,
          createdAt: userRoleAssignments.createdAt,
          userName: users.name,
          localUsername: users.localUsername,
          localAccountStatus: users.localAccountStatus,
          roleName: systemRoles.name,
          roleCode: systemRoles.code,
          roleStatus: systemRoles.status,
          organizationName: organizations.name,
          projectName: projects.name,
        })
        .from(userRoleAssignments)
        .innerJoin(users, eq(userRoleAssignments.userId, users.id))
        .innerJoin(systemRoles, eq(userRoleAssignments.roleId, systemRoles.id))
        .leftJoin(
          organizations,
          eq(userRoleAssignments.organizationId, organizations.id)
        )
        .leftJoin(projects, eq(userRoleAssignments.projectId, projects.id))
        .orderBy(desc(userRoleAssignments.createdAt));
    }),
    /** 某用户已配置的专属操作权限；按业务模块存在专属授权时会覆盖其角色权限矩阵。 */
    userPermissionIds: protectedProcedure
      .input(z.object({ userId: z.number().int().positive() }))
      .query(async ({ ctx, input }) => {
        await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db) return [];
        const rows = await db
          .select({ permissionId: userPermissions.permissionId })
          .from(userPermissions)
          .where(eq(userPermissions.userId, input.userId));
        return rows.map(row => row.permissionId);
      }),
    setUserPermissions: protectedProcedure
      .input(
        z.object({
          userId: z.number().int().positive(),
          permissionIds: z.array(z.number().int().positive()),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db) throw new Error("数据库连接暂不可用");
        await ensureFoundationData(db);
        const [targetUsers, permissionRows] = await Promise.all([
          db
            .select({
              id: users.id,
              name: users.name,
              role: users.role,
              loginMethod: users.loginMethod,
              localAccountStatus: users.localAccountStatus,
            })
            .from(users)
            .where(eq(users.id, input.userId))
            .limit(1),
          db.select({ id: systemPermissions.id }).from(systemPermissions),
        ]);
        const target = targetUsers[0];
        if (!target || target.loginMethod === "deleted_local_manager")
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "该用户不存在或已删除",
          });
        if (target.role === "admin")
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "超级管理员默认拥有全量权限，无需配置用户专属操作权限",
          });
        if (target.localAccountStatus === "disabled")
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "请先启用该用户账号后再配置专属操作权限",
          });
        const activeAssignments = await db
          .select({ id: userRoleAssignments.id })
          .from(userRoleAssignments)
          .where(
            and(
              eq(userRoleAssignments.userId, target.id),
              eq(userRoleAssignments.status, "active")
            )
          )
          .limit(1);
        if (!activeAssignments[0])
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              "请先为该用户分配有效的岗位、部门或项目范围，再配置专属操作权限",
          });
        const uniquePermissionIds = Array.from(new Set(input.permissionIds));
        const validPermissionIds = new Set(
          permissionRows.map(permission => permission.id)
        );
        if (
          uniquePermissionIds.some(
            permissionId => !validPermissionIds.has(permissionId)
          )
        ) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "权限配置中包含无效权限点，请刷新后重新设置",
          });
        }
        await db
          .delete(userPermissions)
          .where(eq(userPermissions.userId, target.id));
        if (uniquePermissionIds.length)
          await db.insert(userPermissions).values(
            uniquePermissionIds.map(permissionId => ({
              userId: target.id,
              permissionId,
              grantedBy: admin.id,
            }))
          );
        await db.insert(auditLogs).values({
          userId: admin.id,
          module: "permission",
          action: "assign_user_permissions",
          targetType: "user",
          targetId: String(target.id),
          summary: `更新用户“${target.name || `用户 #${target.id}`}”的专属操作权限，共 ${uniquePermissionIds.length} 项`,
        });
        dispatchInAppSecurityNotification({
          eventCode: "user_operation_permissions_updated",
          idempotencyKey: `user_operation_permissions_updated:${target.id}:${Date.now()}`,
          recipientUserId: target.id,
          title: "您的专属操作权限已更新",
          content:
            "管理员已更新您的业务操作权限。请重新打开工作台以同步最新授权。",
          deepLink: "/mobile/profile",
        });
        dispatchOfficialAccountSecurityNotification({
          userId: admin.id,
          module: "security",
          eventCode: "user_operation_permissions_updated",
          targetType: "user",
          targetId: String(target.id),
          title: "用户专属操作权限已更新",
          deepLink: "/admin/permission",
        });
        return { success: true };
      }),
    createLocalUser: protectedProcedure
      .input(localManagerAccountInput)
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const database = await getDb();
        if (!database) throw new Error("数据库连接暂不可用");
        const localUsername = normalizeLocalManagerUsername(input.username);
        if (!isValidLocalManagerUsername(localUsername)) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "请输入有效的中国大陆手机号码（11 位）",
          });
        }
        const existing = await database
          .select({ id: users.id })
          .from(users)
          .where(eq(users.localUsername, localUsername))
          .limit(1);
        if (existing[0])
          throw new TRPCError({
            code: "CONFLICT",
            message: "该本地账号已存在",
          });

        await database.insert(users).values({
          openId: createLocalManagerOpenId(localUsername),
          name: input.displayName,
          loginMethod: "local_manager",
          role: "user",
          localUsername,
          localPasswordHash: createLocalManagerPasswordHash(
            input.initialPassword
          ),
          localAccountStatus: input.status,
          localLoginMode: input.loginMode,
          localPasswordChangeRequired: false,
          lastSignedIn: new Date(),
        });
        const [createdUser] = await database
          .select({ id: users.id })
          .from(users)
          .where(eq(users.localUsername, localUsername))
          .limit(1);
        if (!createdUser)
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "普通管理人员账号创建失败，请稍后重试",
          });

        await database.insert(userProfiles).values({
          userId: createdUser.id,
          status: input.status === "active" ? "pending" : "disabled",
        });
        await database.insert(auditLogs).values({
          userId: admin.id,
          module: "permission",
          action: "create_local_manager_account",
          targetType: "user",
          targetId: String(createdUser.id),
          summary: `创建普通管理人员本地账号：${input.displayName}`,
        });
        return { success: true, userId: createdUser.id };
      }),
    setLocalUserStatus: protectedProcedure
      .input(localManagerStatusInput)
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const database = await getDb();
        if (!database) throw new Error("数据库连接暂不可用");
        const [target] = await database
          .select({
            id: users.id,
            name: users.name,
            loginMethod: users.loginMethod,
          })
          .from(users)
          .where(eq(users.id, input.userId))
          .limit(1);
        if (!target || target.loginMethod !== "local_manager") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "仅可启用或停用由后台创建的普通本地账号",
          });
        }
        await database
          .update(users)
          .set({ localAccountStatus: input.status })
          .where(eq(users.id, target.id));
        await database
          .update(userProfiles)
          .set({ status: input.status === "active" ? "pending" : "disabled" })
          .where(eq(userProfiles.userId, target.id));
        await database.insert(auditLogs).values({
          userId: admin.id,
          module: "permission",
          action:
            input.status === "active"
              ? "enable_local_manager_account"
              : "disable_local_manager_account",
          targetType: "user",
          targetId: String(target.id),
          summary: `${input.status === "active" ? "启用" : "停用"}普通管理人员本地账号：${target.name || `用户 #${target.id}`}`,
        });
        return { success: true };
      }),
    updateLocalUser: protectedProcedure
      .input(localManagerAccountUpdateInput)
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const database = await getDb();
        if (!database) throw new Error("数据库连接暂不可用");
        const localUsername = normalizeLocalManagerUsername(input.username);
        if (!isValidLocalManagerUsername(localUsername)) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "请输入有效的中国大陆手机号码（11 位）",
          });
        }
        const [target] = await database
          .select({
            id: users.id,
            name: users.name,
            localAccountStatus: users.localAccountStatus,
            loginMethod: users.loginMethod,
          })
          .from(users)
          .where(eq(users.id, input.userId))
          .limit(1);
        if (!target || target.loginMethod !== "local_manager") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "仅可编辑由后台创建的普通本地账号",
          });
        }
        const [usernameOwner] = await database
          .select({ id: users.id })
          .from(users)
          .where(eq(users.localUsername, localUsername))
          .limit(1);
        if (usernameOwner && usernameOwner.id !== target.id) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "该本地账号已存在",
          });
        }
        const [profile] = await database
          .select({ id: userProfiles.id, status: userProfiles.status })
          .from(userProfiles)
          .where(eq(userProfiles.userId, target.id))
          .limit(1);
        const profileStatus =
          input.status === "disabled"
            ? "disabled"
            : target.localAccountStatus === "disabled"
              ? "pending"
              : (profile?.status ?? "pending");
        await database
          .update(users)
          .set({
            openId: createLocalManagerOpenId(localUsername),
            localUsername,
            name: input.displayName,
            localAccountStatus: input.status,
            localLoginMode: input.loginMode,
          })
          .where(
            and(eq(users.id, target.id), eq(users.loginMethod, "local_manager"))
          );
        if (profile) {
          await database
            .update(userProfiles)
            .set({ status: profileStatus })
            .where(eq(userProfiles.id, profile.id));
        } else {
          await database
            .insert(userProfiles)
            .values({ userId: target.id, status: profileStatus });
        }
        await database.insert(auditLogs).values({
          userId: admin.id,
          module: "permission",
          action: "update_local_manager_account",
          targetType: "user",
          targetId: String(target.id),
          summary: `编辑普通管理人员本地账号：${input.displayName}`,
        });
        return { success: true };
      }),
    resetLocalUserPassword: protectedProcedure
      .input(localManagerPasswordResetInput)
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const database = await getDb();
        if (!database) throw new Error("数据库连接暂不可用");
        const [target] = await database
          .select({
            id: users.id,
            name: users.name,
            loginMethod: users.loginMethod,
          })
          .from(users)
          .where(eq(users.id, input.userId))
          .limit(1);
        if (!target || target.loginMethod !== "local_manager") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "仅可重置由后台创建的普通本地账号密码",
          });
        }
        await database
          .update(users)
          .set({
            localPasswordHash: createLocalManagerPasswordHash(
              input.newPassword
            ),
            localPasswordChangeRequired: false,
          })
          .where(
            and(eq(users.id, target.id), eq(users.loginMethod, "local_manager"))
          );
        await database.insert(auditLogs).values({
          userId: admin.id,
          module: "security",
          action: "reset_local_manager_password",
          targetType: "user",
          targetId: String(target.id),
          summary: `重置普通管理人员账号密码：${target.name || `用户 #${target.id}`}`,
        });
        return { success: true };
      }),
    deleteLocalUser: protectedProcedure
      .input(localManagerDeleteInput)
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const database = await getDb();
        if (!database) throw new Error("数据库连接暂不可用");
        const [target] = await database
          .select({
            id: users.id,
            name: users.name,
            loginMethod: users.loginMethod,
          })
          .from(users)
          .where(eq(users.id, input.userId))
          .limit(1);
        if (!target || target.loginMethod !== "local_manager") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "仅可删除由后台创建的普通本地账号",
          });
        }
        const [
          roleAssignments,
          managedOrganizations,
          operatedMachines,
          drivenVehicles,
          dailyReports,
          laborVerifications,
          payrolls,
          purchaseRequestsByUser,
          purchaseOrdersByUser,
          inventoryOperations,
          measurementClaimsByUser,
          evidenceUploads,
        ] = await Promise.all([
          database
            .select({ total: count() })
            .from(userRoleAssignments)
            .where(eq(userRoleAssignments.userId, target.id)),
          database
            .select({ total: count() })
            .from(organizations)
            .where(eq(organizations.managerUserId, target.id)),
          database
            .select({ total: count() })
            .from(machines)
            .where(eq(machines.operatorUserId, target.id)),
          database
            .select({ total: count() })
            .from(transportVehicles)
            .where(eq(transportVehicles.driverUserId, target.id)),
          database
            .select({ total: count() })
            .from(constructionDailyReports)
            .where(
              or(
                eq(constructionDailyReports.createdBy, target.id),
                eq(constructionDailyReports.reviewedBy, target.id)
              )
            ),
          database
            .select({ total: count() })
            .from(laborWorkers)
            .where(eq(laborWorkers.identityVerifiedBy, target.id)),
          database
            .select({ total: count() })
            .from(payrollStatements)
            .where(
              or(
                eq(payrollStatements.submittedBy, target.id),
                eq(payrollStatements.accountantId, target.id)
              )
            ),
          database
            .select({ total: count() })
            .from(purchaseRequests)
            .where(
              or(
                eq(purchaseRequests.requesterId, target.id),
                eq(purchaseRequests.approvedBy, target.id),
                eq(purchaseRequests.stockedBy, target.id)
              )
            ),
          database
            .select({ total: count() })
            .from(purchaseOrders)
            .where(
              or(
                eq(purchaseOrders.createdBy, target.id),
                eq(purchaseOrders.confirmedBy, target.id)
              )
            ),
          database
            .select({ total: count() })
            .from(inventoryTransactions)
            .where(eq(inventoryTransactions.operatorId, target.id)),
          database
            .select({ total: count() })
            .from(measurementClaims)
            .where(
              or(
                eq(measurementClaims.submittedBy, target.id),
                eq(measurementClaims.reviewedBy, target.id),
                eq(measurementClaims.accountantId, target.id)
              )
            ),
          database
            .select({ total: count() })
            .from(evidenceRecords)
            .where(eq(evidenceRecords.uploadedBy, target.id)),
        ]);
        const blockers = [
          ["组织负责人", managedOrganizations[0]?.total],
          ["机械操作员", operatedMachines[0]?.total],
          ["车辆驾驶员", drivenVehicles[0]?.total],
          ["施工日报", dailyReports[0]?.total],
          ["劳务实名核验", laborVerifications[0]?.total],
          ["工资审核或提交", payrolls[0]?.total],
          ["采购申请", purchaseRequestsByUser[0]?.total],
          ["采购订单", purchaseOrdersByUser[0]?.total],
          ["库存流水", inventoryOperations[0]?.total],
          ["计量申报", measurementClaimsByUser[0]?.total],
          ["影像证据", evidenceUploads[0]?.total],
        ]
          .filter(([, total]) => Number(total ?? 0) > 0)
          .map(([label, total]) => `${label} ${total} 条`);
        if (blockers.length > 0) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: `该账号仍关联业务记录或资源责任：${blockers.join("、")}。请先完成交接或改派后再删除。`,
          });
        }
        await database
          .update(userRoleAssignments)
          .set({ status: "revoked" })
          .where(
            and(
              eq(userRoleAssignments.userId, target.id),
              eq(userRoleAssignments.status, "active")
            )
          );
        await database
          .delete(userPermissions)
          .where(eq(userPermissions.userId, target.id));
        await database
          .delete(userProfiles)
          .where(eq(userProfiles.userId, target.id));
        await database
          .update(users)
          .set({
            openId: `deleted-local-manager:${target.id}:${Date.now()}`,
            name: `已删除账号 #${target.id}`,
            loginMethod: "deleted_local_manager",
            localUsername: null,
            localPasswordHash: null,
            localAccountStatus: "disabled",
            localPasswordChangeRequired: false,
          })
          .where(
            and(eq(users.id, target.id), eq(users.loginMethod, "local_manager"))
          );
        await database.insert(auditLogs).values({
          userId: admin.id,
          module: "permission",
          action: "delete_local_manager_account",
          targetType: "user",
          targetId: String(target.id),
          summary: `删除普通管理人员本地账号并撤销 ${Number(roleAssignments[0]?.total ?? 0)} 项角色授权：${target.name || `用户 #${target.id}`}`,
        });
        return {
          success: true,
          revokedAssignmentCount: Number(roleAssignments[0]?.total ?? 0),
        };
      }),
    saveAssignment: protectedProcedure
      .input(
        z.object({
          id: z.number().int().positive().optional(),
          userId: z.number().int().positive(),
          roleId: z.number().int().positive(),
          organizationId: z.number().int().positive().nullable().optional(),
          projectId: z.number().int().positive().nullable().optional(),
          validFrom: z.string().datetime().nullable().optional(),
          validTo: z.string().datetime().nullable().optional(),
          status: z.enum(["active", "revoked", "expired"]).default("active"),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db) throw new Error("数据库连接暂不可用");
        const validFrom = input.validFrom ? new Date(input.validFrom) : null;
        const validTo = input.validTo ? new Date(input.validTo) : null;
        if (validFrom && validTo && validTo <= validFrom) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "授权失效时间必须晚于生效时间",
          });
        }
        const [targetUser] = await db
          .select({ id: users.id, loginMethod: users.loginMethod })
          .from(users)
          .where(eq(users.id, input.userId))
          .limit(1);
        if (!targetUser)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "请选择有效的管理人员账号",
          });
        const [assignedRole] = await db
          .select({ code: systemRoles.code })
          .from(systemRoles)
          .where(eq(systemRoles.id, input.roleId))
          .limit(1);
        if (!assignedRole)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "请选择有效的系统角色",
          });
        if (
          targetUser.loginMethod === "local_manager" &&
          assignedRole.code === "SUPER_ADMIN"
        ) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "普通管理人员账号不得被授予超级管理员权限",
          });
        }
        if (
          assignedRole.code !== "SUPER_ADMIN" &&
          !input.organizationId &&
          !input.projectId
        ) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "业务角色至少须选择所属部门/项目部或具体项目范围",
          });
        }
        if (input.organizationId) {
          const [department] = await db
            .select({ type: organizations.type, status: organizations.status })
            .from(organizations)
            .where(eq(organizations.id, input.organizationId))
            .limit(1);
          if (
            !department ||
            (department.type !== "department" &&
              department.type !== "project_department") ||
            department.status !== "active"
          ) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "所属部门必须是启用中的部门或项目部节点",
            });
          }
        }
        if (input.projectId) {
          const [project] = await db
            .select({ status: projects.status })
            .from(projects)
            .where(eq(projects.id, input.projectId))
            .limit(1);
          if (!project || project.status === "archived") {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "授权项目必须是未归档的有效项目节点",
            });
          }
        }
        // 具体项目是最小范围。保存时主动清空部门字段，避免“部门 + 项目”历史组合被运行时误判为部门级授权。
        const projectId = input.projectId ?? null;
        const organizationId = projectId
          ? null
          : (input.organizationId ?? null);
        const values = {
          ...input,
          organizationId,
          projectId,
          validFrom,
          validTo,
          grantedBy: admin.id,
        };
        if (input.id)
          await db
            .update(userRoleAssignments)
            .set(values)
            .where(eq(userRoleAssignments.id, input.id));
        else await db.insert(userRoleAssignments).values(values);
        await db.insert(auditLogs).values({
          userId: admin.id,
          module: "permission",
          action: input.id ? "update_assignment" : "grant_role",
          targetType: "user",
          targetId: String(input.userId),
          summary: projectId
            ? `维护用户角色与具体项目范围 #${projectId}`
            : "维护用户角色与部门数据范围",
        });
        const assignmentEventCode =
          input.status === "revoked"
            ? "user_access_revoked"
            : "user_access_updated";
        dispatchInAppSecurityNotification({
          eventCode: assignmentEventCode,
          idempotencyKey: `${assignmentEventCode}:${input.id ?? "new"}:${input.userId}:${input.roleId}:${Date.now()}`,
          recipientUserId: input.userId,
          title:
            input.status === "revoked"
              ? "您的业务授权已被撤销"
              : "您的业务授权已更新",
          content:
            input.status === "revoked"
              ? "管理员已调整您的系统授权。请重新打开工作台以同步最新权限。"
              : "管理员已更新您的岗位或数据范围。请重新打开工作台以同步最新权限。",
          deepLink: "/mobile/profile",
        });
        dispatchOfficialAccountSecurityNotification({
          userId: admin.id,
          module: "security",
          eventCode: assignmentEventCode,
          targetType: "user",
          targetId: String(input.userId),
          title:
            input.status === "revoked"
              ? "用户业务授权已撤销"
              : "用户业务授权已更新",
          deepLink: "/admin/permission",
        });
        return { success: true };
      }),
  }),

  /**
   * 微信授权登录管理只向超级管理员开放。查询结果禁止包含 OpenID、授权码、令牌、密钥和设备原始指纹；
   * 账号主键仅供受控解除绑定操作使用，前端不展示。
   */
  wechatLogin: router({
    list: protectedProcedure.query(async ({ ctx }) => {
      await assertSuperAdmin(ctx);
      const db = await getDb();
      if (!db) return [];
      const [bindings, assignments, devices] = await Promise.all([
        db
          .select({
            userId: officialAccountBindings.userId,
            displayName: users.name,
            localUsername: users.localUsername,
            localAccountStatus: users.localAccountStatus,
            loginMode: users.localLoginMode,
            profileStatus: userProfiles.status,
            positionName: positions.name,
            bindingStatus: officialAccountBindings.status,
            bindingSource: officialAccountBindings.bindingSource,
            boundAt: officialAccountBindings.boundAt,
            lastVerifiedAt: officialAccountBindings.lastVerifiedAt,
            lastFailureAt: officialAccountBindings.lastFailureAt,
            failureCount: officialAccountBindings.failureCount,
            lastSignedIn: users.lastSignedIn,
          })
          .from(officialAccountBindings)
          .innerJoin(users, eq(officialAccountBindings.userId, users.id))
          .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
          .leftJoin(positions, eq(userProfiles.positionId, positions.id))
          .orderBy(desc(officialAccountBindings.updatedAt)),
        db
          .select({
            userId: userRoleAssignments.userId,
            roleName: systemRoles.name,
            organizationName: organizations.name,
            projectName: projects.name,
          })
          .from(userRoleAssignments)
          .innerJoin(
            systemRoles,
            eq(userRoleAssignments.roleId, systemRoles.id)
          )
          .leftJoin(
            organizations,
            eq(userRoleAssignments.organizationId, organizations.id)
          )
          .leftJoin(projects, eq(userRoleAssignments.projectId, projects.id))
          .where(eq(userRoleAssignments.status, "active")),
        db
          .select({
            userId: attendanceDeviceBindings.userId,
            deviceLabel: attendanceDeviceBindings.deviceLabel,
            status: attendanceDeviceBindings.status,
            lastUsedAt: attendanceDeviceBindings.lastUsedAt,
          })
          .from(attendanceDeviceBindings)
          .where(eq(attendanceDeviceBindings.status, "active")),
      ]);
      const roleMap = new Map<number, string[]>();
      const scopeMap = new Map<number, string[]>();
      for (const assignment of assignments) {
        if (assignment.roleName)
          roleMap.set(assignment.userId, [
            ...(roleMap.get(assignment.userId) ?? []),
            assignment.roleName,
          ]);
        const scope = assignment.projectName ?? assignment.organizationName;
        if (scope)
          scopeMap.set(assignment.userId, [
            ...(scopeMap.get(assignment.userId) ?? []),
            scope,
          ]);
      }
      const deviceMap = new Map<
        number,
        { label: string | null; lastUsedAt: Date | null }
      >();
      for (const device of devices) {
        const current = deviceMap.get(device.userId);
        if (
          !current ||
          (device.lastUsedAt?.getTime() ?? 0) >
            (current.lastUsedAt?.getTime() ?? 0)
        ) {
          deviceMap.set(device.userId, {
            label: device.deviceLabel,
            lastUsedAt: device.lastUsedAt,
          });
        }
      }
      return bindings.map(binding => ({
        ...binding,
        roleNames: Array.from(new Set(roleMap.get(binding.userId) ?? [])),
        scopeNames: Array.from(new Set(scopeMap.get(binding.userId) ?? [])),
        deviceLabel: deviceMap.get(binding.userId)?.label ?? null,
        deviceLastUsedAt: deviceMap.get(binding.userId)?.lastUsedAt ?? null,
      }));
    }),
    revoke: protectedProcedure
      .input(wechatBindingUserInput)
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db) throw new Error("数据库连接暂不可用");
        const [binding] = await db
          .select({
            id: officialAccountBindings.id,
            status: officialAccountBindings.status,
            userId: officialAccountBindings.userId,
            displayName: users.name,
          })
          .from(officialAccountBindings)
          .innerJoin(users, eq(officialAccountBindings.userId, users.id))
          .where(eq(officialAccountBindings.userId, input.userId))
          .limit(1);
        if (!binding)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "该人员尚未完成微信授权绑定",
          });
        if (binding.status !== "revoked") {
          await db
            .update(officialAccountBindings)
            .set({ status: "revoked", lastFailureAt: new Date() })
            .where(eq(officialAccountBindings.id, binding.id));
          await db.insert(auditLogs).values({
            userId: admin.id,
            module: "security",
            action: "wechat_oauth_binding_revoked",
            targetType: "official_account_binding",
            targetId: String(binding.userId),
            summary: `解除微信授权登录绑定：${binding.displayName || "未命名人员"}；该人员须重新微信授权后方可恢复服务号身份关联`,
          });
        }
        return { success: true };
      }),
  }),

  settings: router({
    list: protectedProcedure.query(async ({ ctx }) => {
      await assertSuperAdmin(ctx);
      const db = await getDb();
      if (!db) return [];
      const settings = await db
        .select({
          id: systemSettings.id,
          category: systemSettings.category,
          settingKey: systemSettings.settingKey,
          displayName: systemSettings.displayName,
          valueJson: systemSettings.valueJson,
          valuePreview: systemSettings.valuePreview,
          isSensitive: systemSettings.isSensitive,
          status: systemSettings.status,
          version: systemSettings.version,
          publishedAt: systemSettings.publishedAt,
          updatedAt: systemSettings.updatedAt,
          remarks: systemSettings.remarks,
        })
        .from(systemSettings)
        .orderBy(systemSettings.category, systemSettings.settingKey);
      return settings.filter(
        setting => !RETIRED_NOTIFICATION_SETTING_KEYS.has(setting.settingKey) && !isSiteOperationsSetting(setting.settingKey)
      );
    }),
    /**
     * 服务号接入的五项参数作为一个原子配置组保存并发布，避免管理员逐项草稿/发布造成半配置状态。
     * 敏感字段在后续修订时允许留空，表示保留既有密文；接口永不返回密钥明文。
     */
    saveOfficialAccountConfiguration: protectedProcedure
      .input(officialAccountConfigurationInput)
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db) throw new Error("数据库连接暂不可用");
        const definitions = [
          {
            settingKey: "WECHAT_OFFICIAL_APP_ID",
            displayName: "微信公众号服务号 AppID",
            value: input.appId,
            isSensitive: false,
            remarks: "服务号 AppID；用于员工微信身份绑定和业务通知。",
          },
          {
            settingKey: OFFICIAL_ACCOUNT_APP_SECRET_KEY,
            displayName: "微信公众号服务号 AppSecret",
            value: input.appSecret,
            isSensitive: true,
            remarks: "服务号 AppSecret；仅服务端 AES-GCM 加密托管。",
          },
          {
            settingKey: "WECHAT_OFFICIAL_APP_URL",
            displayName: "公众号业务跳转地址",
            value: input.appUrl,
            isSensitive: false,
            remarks:
              "正式 HTTPS 站点根地址；用于模板消息跳转和员工 OAuth 绑定回调。",
          },
          {
            settingKey: "WECHAT_OFFICIAL_EGRESS_URL",
            displayName: "微信 API 固定出口网关地址",
            value: input.egressUrl,
            isSensitive: false,
            remarks: "服务端访问微信 API 的固定出口地址。",
          },
          {
            settingKey: OFFICIAL_ACCOUNT_EGRESS_SECRET_KEY,
            displayName: "固定出口网关签名密钥",
            value: input.egressSigningSecret,
            isSensitive: true,
            remarks: "固定出口网关签名密钥；仅服务端 AES-GCM 加密托管。",
          },
        ] as const;
        const keys = definitions.map(item => item.settingKey);
        const existingRows = await db
          .select()
          .from(systemSettings)
          .where(inArray(systemSettings.settingKey, keys));
        const existingByKey = new Map(
          existingRows.map(item => [item.settingKey, item])
        );

        await db.transaction(async tx => {
          for (const definition of definitions) {
            const existing = existingByKey.get(definition.settingKey);
            const submittedValue = definition.value.trim();
            const preserveExistingSecret =
              definition.isSensitive && !submittedValue;
            if (!definition.isSensitive && !submittedValue)
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: `请填写${definition.displayName}`,
              });
            if (preserveExistingSecret && !existing?.secretEncrypted)
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: `首次配置必须填写${definition.displayName}`,
              });
            assertOfficialAccountSettingContract({
              settingKey: definition.settingKey,
              value: submittedValue,
              isSensitive: definition.isSensitive,
            });
            const nextValue = submittedValue;
            if (existing) {
              const nextVersion = existing.version + 1;
              const writeResult = await tx
                .update(systemSettings)
                .set({
                  category: "微信公众号服务号",
                  displayName: definition.displayName,
                  valueJson: definition.isSensitive ? null : nextValue,
                  secretEncrypted: definition.isSensitive
                    ? preserveExistingSecret
                      ? existing.secretEncrypted
                      : encryptSecret(nextValue)
                    : null,
                  valuePreview: definition.isSensitive
                    ? preserveExistingSecret
                      ? existing.valuePreview
                      : maskSecret(nextValue)
                    : nextValue.slice(0, 256),
                  isSensitive: definition.isSensitive,
                  status: "published",
                  version: nextVersion,
                  publishedAt: new Date(),
                  remarks: definition.remarks,
                  updatedBy: admin.id,
                })
                .where(
                  and(
                    eq(systemSettings.id, existing.id),
                    eq(systemSettings.version, existing.version)
                  )
                );
              assertVersionedSettingWrite(writeResult);
              const snapshot = {
                category: existing.category,
                settingKey: existing.settingKey,
                displayName: existing.displayName,
                valueJson: existing.valueJson,
                secretEncrypted: existing.secretEncrypted,
                valuePreview: existing.valuePreview,
                isSensitive: existing.isSensitive,
                remarks: existing.remarks,
              };
              await tx.insert(configPublishLogs).values({
                settingId: existing.id,
                operation: "publish",
                version: nextVersion,
                operatorId: admin.id,
                snapshotJson: JSON.stringify(snapshot),
              });
            } else {
              await tx.insert(systemSettings).values({
                category: "微信公众号服务号",
                settingKey: definition.settingKey,
                displayName: definition.displayName,
                valueJson: definition.isSensitive ? null : nextValue,
                secretEncrypted: definition.isSensitive
                  ? encryptSecret(nextValue)
                  : null,
                valuePreview: definition.isSensitive
                  ? maskSecret(nextValue)
                  : nextValue.slice(0, 256),
                isSensitive: definition.isSensitive,
                status: "published",
                publishedAt: new Date(),
                remarks: definition.remarks,
                updatedBy: admin.id,
              });
            }
          }
          await tx.insert(auditLogs).values({
            userId: admin.id,
            module: "settings",
            action: "save_official_account_configuration",
            targetType: "official_account",
            targetId: "configuration_bundle",
            summary: "一次性保存并发布服务号五项基础配置",
          });
        });
        const validation = await testPublishedOfficialAccountConfiguration();
        return { success: validation.success, message: validation.message };
      }),
    getOfficialAccountMessagePushConfiguration: protectedProcedure.query(
      async ({ ctx }) => {
        await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db) {
          return {
            configured: false,
            callbackUrl: null as string | null,
            appUrl: null as string | null,
            appUrlConfigured: false,
            tokenConfigured: false,
            tokenPreview: null as string | null,
            mode: "明文模式" as const,
            dataFormat: "XML" as const,
            updatedAt: null as Date | null,
            publishedAt: null as Date | null,
            statusText: "数据库连接暂不可用",
          };
        }
        const rows = await db
          .select({
            settingKey: systemSettings.settingKey,
            valueJson: systemSettings.valueJson,
            valuePreview: systemSettings.valuePreview,
            secretEncrypted: systemSettings.secretEncrypted,
            status: systemSettings.status,
            updatedAt: systemSettings.updatedAt,
            publishedAt: systemSettings.publishedAt,
          })
          .from(systemSettings)
          .where(
            inArray(systemSettings.settingKey, [
              "WECHAT_OFFICIAL_APP_URL",
              "WECHAT_OFFICIAL_EVENT_TOKEN",
              "WECHAT_OFFICIAL_EVENT_AES_KEY",
            ])
          );
        const published = new Map(
          rows
            .filter(row => row.status === "published")
            .map(row => [row.settingKey, row])
        );
        const appUrl =
          published.get("WECHAT_OFFICIAL_APP_URL")?.valueJson?.trim() || null;
        const callbackUrl = buildOfficialAccountMessageCallbackUrl(appUrl);
        const tokenSetting = published.get("WECHAT_OFFICIAL_EVENT_TOKEN");
        const tokenConfigured = Boolean(tokenSetting?.secretEncrypted);
        const aesSetting = published.get("WECHAT_OFFICIAL_EVENT_AES_KEY");
        const encodingAesKeyConfigured = Boolean(aesSetting?.secretEncrypted);
        return {
          configured: Boolean(callbackUrl && tokenConfigured),
          callbackUrl,
          appUrl,
          appUrlConfigured: Boolean(callbackUrl),
          tokenConfigured,
          tokenPreview: tokenSetting?.valuePreview ?? null,
          encodingAesKeyConfigured,
          encodingAesKeyPreview: aesSetting?.valuePreview ?? null,
          mode: "明文模式" as const,
          dataFormat: "XML" as const,
          updatedAt: tokenSetting?.updatedAt ?? aesSetting?.updatedAt ?? null,
          publishedAt:
            tokenSetting?.publishedAt ?? aesSetting?.publishedAt ?? null,
          statusText:
            callbackUrl && tokenConfigured
              ? "已具备微信消息推送保存条件；明文模式下 EncodingAESKey 可为空或按微信页面填写"
              : callbackUrl
                ? "请配置消息推送 Token"
                : "请先发布公众号业务跳转地址",
        };
      }
    ),
    saveOfficialAccountMessagePushConfiguration: protectedProcedure
      .input(officialAccountMessagePushConfigurationInput)
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db) throw new Error("数据库连接暂不可用");
        const existingRows = await db
          .select()
          .from(systemSettings)
          .where(
            inArray(systemSettings.settingKey, [
              "WECHAT_OFFICIAL_EVENT_TOKEN",
              "WECHAT_OFFICIAL_EVENT_AES_KEY",
            ])
          );
        const existingByKey = new Map(
          existingRows.map(setting => [setting.settingKey, setting])
        );
        const existingToken = existingByKey.get("WECHAT_OFFICIAL_EVENT_TOKEN");
        const submittedToken = input.eventToken.trim();
        const submittedAesKey = input.encodingAesKey.trim();
        if (!submittedToken && !existingToken?.secretEncrypted)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              "首次配置消息推送 Token 必须填写；该 Token 必须同时填入微信公众平台",
          });
        if (!submittedToken && !submittedAesKey) {
          const status = await loadPublishedOfficialAccountEventConfig();
          return {
            success: Boolean(status.config),
            message: status.config
              ? "消息推送 Token 与 EncodingAESKey 已保持不变，可继续在微信公众平台保存同一组参数"
              : "现有消息推送配置不可用，请重新输入 Token",
          };
        }
        const token = submittedToken
          ? normalizeOfficialAccountEventToken(submittedToken)
          : "";
        const encodingAesKey =
          normalizeOfficialAccountEncodingAesKey(submittedAesKey);
        await db.transaction(async tx => {
          if (token)
            await upsertSensitiveOfficialAccountSetting(tx, {
              adminId: admin.id,
              settingKey: "WECHAT_OFFICIAL_EVENT_TOKEN",
              displayName: "微信服务号消息推送 Token",
              secretValue: token,
              remarks:
                "微信公众平台“域名与消息推送配置 → 消息推送”的 Token；用于验证 /api/official-account/messages 回调签名。",
            });
          if (encodingAesKey)
            await upsertSensitiveOfficialAccountSetting(tx, {
              adminId: admin.id,
              settingKey: "WECHAT_OFFICIAL_EVENT_AES_KEY",
              displayName: "微信服务号 EncodingAESKey",
              secretValue: encodingAesKey,
              remarks:
                "微信公众平台“域名与消息推送配置 → 消息推送”的 EncodingAESKey；明文模式可为空，兼容微信后台强制填写或后续加密模式切换。",
            });
          await tx.insert(auditLogs).values({
            userId: admin.id,
            module: "settings",
            action: "save_official_account_message_push_configuration",
            targetType: "official_account",
            targetId: "message_push",
            summary:
              "保存并发布服务号消息推送 URL、Token 与 EncodingAESKey 配置；后台展示明文/XML 填写说明",
          });
        });
        return {
          success: true,
          message:
            "消息推送 Token / EncodingAESKey 已按填写项加密发布；请在微信公众平台填写同一组参数并保存",
        };
      }),
    getNotificationChannelConfiguration: protectedProcedure.query(
      async ({ ctx }) => {
        await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db) throw new Error("数据库连接暂不可用");
        const rows = await db
          .select({
            settingKey: systemSettings.settingKey,
            valueJson: systemSettings.valueJson,
            valuePreview: systemSettings.valuePreview,
            secretEncrypted: systemSettings.secretEncrypted,
            status: systemSettings.status,
          })
          .from(systemSettings)
          .where(
            and(
              eq(systemSettings.status, "published"),
              inArray(systemSettings.settingKey, [
                ...NOTIFICATION_CHANNEL_SETTING_KEYS,
              ])
            )
          );
        const byKey = new Map(rows.map(row => [row.settingKey, row]));
        const parseModules = (key: string) => {
          try {
            const value = JSON.parse(
              byKey.get(key)?.valueJson ?? "[]"
            ) as unknown;
            return Array.isArray(value)
              ? value.filter(
                  item =>
                    typeof item === "string" &&
                    notificationModuleCode.options.includes(item as never)
                )
              : [];
          } catch {
            return [];
          }
        };
        const parseSmsEventTemplates = () => {
          try {
            const value = JSON.parse(
              byKey.get("SMS_EVENT_TEMPLATE_CONFIGS")?.valueJson ?? "[]"
            ) as unknown;
            if (!Array.isArray(value)) return [];
            const seen = new Set<string>();
            return value.flatMap(item => {
              if (!item || typeof item !== "object") return [];
              const candidate = item as {
                eventCode?: unknown;
                templateCode?: unknown;
                enabled?: unknown;
              };
              if (
                typeof candidate.eventCode !== "string" ||
                !smsEventCode.options.includes(candidate.eventCode as never) ||
                seen.has(candidate.eventCode)
              )
                return [];
              seen.add(candidate.eventCode);
              return [
                {
                  eventCode: candidate.eventCode,
                  templateCode:
                    typeof candidate.templateCode === "string"
                      ? candidate.templateCode.slice(0, 128)
                      : "",
                  enabled: candidate.enabled === true,
                },
              ];
            });
          } catch {
            return [];
          }
        };
        const provider = byKey.get("SMS_NOTIFICATION_PROVIDER")?.valueJson;
        return {
          smsEnabled:
            byKey.get("SMS_NOTIFICATION_ENABLED")?.valueJson === "true",
          smsProvider:
            provider === "aliyun" || provider === "tencent" ? provider : "none",
          smsModules: parseModules("SMS_NOTIFICATION_MODULES"),
          aliyunAccessKeyConfigured: Boolean(
            byKey.get("SMS_ALIYUN_ACCESS_KEY_ID")?.secretEncrypted &&
              byKey.get("SMS_ALIYUN_ACCESS_KEY_SECRET")?.secretEncrypted
          ),
          aliyunSignName: byKey.get("SMS_ALIYUN_SIGN_NAME")?.valueJson ?? "",
          aliyunTemplateCode:
            byKey.get("SMS_ALIYUN_TEMPLATE_CODE")?.valueJson ?? "",
          smsEventTemplates: parseSmsEventTemplates(),
          tencentSecretConfigured: Boolean(
            byKey.get("SMS_TENCENT_SECRET_ID")?.secretEncrypted &&
              byKey.get("SMS_TENCENT_SECRET_KEY")?.secretEncrypted
          ),
          tencentSdkAppId: byKey.get("SMS_TENCENT_SDK_APP_ID")?.valueJson ?? "",
          tencentSignName: byKey.get("SMS_TENCENT_SIGN_NAME")?.valueJson ?? "",
          tencentTemplateId:
            byKey.get("SMS_TENCENT_TEMPLATE_ID")?.valueJson ?? "",
          officialEnabled:
            byKey.get("WECHAT_OFFICIAL_NOTIFICATION_ENABLED")?.valueJson ===
            "true",
          officialModules: parseModules("WECHAT_OFFICIAL_NOTIFICATION_MODULES"),
        };
      }
    ),
    saveNotificationChannelConfiguration: protectedProcedure
      .input(notificationChannelConfigurationInput)
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db) throw new Error("数据库连接暂不可用");
        if (input.smsEnabled && input.smsProvider === "none")
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "启用短信通知前请选择阿里云短信或腾讯云短信",
          });
        const uniqueEventCodes = new Set(
          input.smsEventTemplates.map(item => item.eventCode)
        );
        if (uniqueEventCodes.size !== input.smsEventTemplates.length)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "同一业务事件只能配置一个短信模板",
          });
        if (
          input.smsEventTemplates.some(
            item => item.enabled && !item.templateCode
          )
        )
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "启用短信模板前请填写已审核的模板编码",
          });
        const unique = (items: string[]) => Array.from(new Set(items));
        const definitions = [
          {
            key: "SMS_NOTIFICATION_ENABLED",
            name: "短信通知总开关",
            value: String(input.smsEnabled),
            sensitive: false,
          },
          {
            key: "SMS_NOTIFICATION_PROVIDER",
            name: "短信服务商",
            value: input.smsProvider,
            sensitive: false,
          },
          {
            key: "SMS_NOTIFICATION_MODULES",
            name: "短信通知业务模块",
            value: JSON.stringify(unique(input.smsModules)),
            sensitive: false,
          },
          {
            key: "SMS_ALIYUN_ACCESS_KEY_ID",
            name: "阿里云短信 AccessKey ID",
            value: input.aliyunAccessKeyId.trim(),
            sensitive: true,
          },
          {
            key: "SMS_ALIYUN_ACCESS_KEY_SECRET",
            name: "阿里云短信 AccessKey Secret",
            value: input.aliyunAccessKeySecret.trim(),
            sensitive: true,
          },
          {
            key: "SMS_ALIYUN_SIGN_NAME",
            name: "阿里云短信签名",
            value: input.aliyunSignName,
            sensitive: false,
          },
          {
            key: "SMS_ALIYUN_TEMPLATE_CODE",
            name: "阿里云短信模板 Code",
            value: input.aliyunTemplateCode,
            sensitive: false,
          },
          {
            key: "SMS_EVENT_TEMPLATE_CONFIGS",
            name: "短信业务事件模板配置",
            value: JSON.stringify(input.smsEventTemplates),
            sensitive: false,
          },
          {
            key: "SMS_TENCENT_SECRET_ID",
            name: "腾讯云短信 SecretId",
            value: input.tencentSecretId.trim(),
            sensitive: true,
          },
          {
            key: "SMS_TENCENT_SECRET_KEY",
            name: "腾讯云短信 SecretKey",
            value: input.tencentSecretKey.trim(),
            sensitive: true,
          },
          {
            key: "SMS_TENCENT_SDK_APP_ID",
            name: "腾讯云短信 SdkAppId",
            value: input.tencentSdkAppId,
            sensitive: false,
          },
          {
            key: "SMS_TENCENT_SIGN_NAME",
            name: "腾讯云短信签名",
            value: input.tencentSignName,
            sensitive: false,
          },
          {
            key: "SMS_TENCENT_TEMPLATE_ID",
            name: "腾讯云短信模板 ID",
            value: input.tencentTemplateId,
            sensitive: false,
          },
          {
            key: "WECHAT_OFFICIAL_NOTIFICATION_ENABLED",
            name: "服务号即时通知总开关",
            value: String(input.officialEnabled),
            sensitive: false,
          },
          {
            key: "WECHAT_OFFICIAL_NOTIFICATION_MODULES",
            name: "服务号即时通知业务模块",
            value: JSON.stringify(unique(input.officialModules)),
            sensitive: false,
          },
        ] as const;
        const existingRows = await db
          .select()
          .from(systemSettings)
          .where(
            inArray(
              systemSettings.settingKey,
              definitions.map(item => item.key)
            )
          );
        const existingByKey = new Map(
          existingRows.map(row => [row.settingKey, row])
        );
        await db.transaction(async tx => {
          for (const definition of definitions) {
            const existing = existingByKey.get(definition.key);
            const preserveSecret = definition.sensitive && !definition.value;
            if (
              definition.sensitive &&
              preserveSecret &&
              !existing?.secretEncrypted
            )
              continue;
            const next = {
              category: "通知通道",
              displayName: definition.name,
              valueJson: definition.sensitive ? null : definition.value,
              secretEncrypted: definition.sensitive
                ? preserveSecret
                  ? (existing?.secretEncrypted ?? null)
                  : encryptSecret(definition.value)
                : null,
              valuePreview: definition.sensitive
                ? preserveSecret
                  ? (existing?.valuePreview ?? null)
                  : maskSecret(definition.value)
                : definition.value.slice(0, 256),
              isSensitive: definition.sensitive,
              status: "published" as const,
              publishedAt: new Date(),
              remarks: definition.sensitive
                ? "仅服务端 AES-GCM 加密托管；页面和审计不回显明文。"
                : "通知通道路由与模块选择；发送失败不回滚业务。",
              updatedBy: admin.id,
            };
            if (existing) {
              const nextVersion = existing.version + 1;
              const write = await tx
                .update(systemSettings)
                .set({ ...next, version: nextVersion })
                .where(
                  and(
                    eq(systemSettings.id, existing.id),
                    eq(systemSettings.version, existing.version)
                  )
                );
              assertVersionedSettingWrite(write);
              await tx.insert(configPublishLogs).values({
                settingId: existing.id,
                operation: "publish",
                version: nextVersion,
                operatorId: admin.id,
                snapshotJson: JSON.stringify({
                  settingKey: existing.settingKey,
                  valuePreview: existing.valuePreview,
                  isSensitive: existing.isSensitive,
                }),
              });
            } else {
              const created = await tx
                .insert(systemSettings)
                .values({ settingKey: definition.key, version: 1, ...next });
              const settingId = Number(
                (created[0] as { insertId?: number } | undefined)?.insertId ?? 0
              );
              if (settingId)
                await tx.insert(configPublishLogs).values({
                  settingId,
                  operation: "publish",
                  version: 1,
                  operatorId: admin.id,
                  snapshotJson: null,
                });
            }
          }
          await tx.insert(auditLogs).values({
            userId: admin.id,
            module: "settings",
            action: "save_notification_channel_configuration",
            targetType: "notification_channel",
            targetId: "sms_and_official",
            summary: `发布通知通道配置：短信 ${input.smsEnabled ? input.smsProvider : "关闭"}，服务号即时通知 ${input.officialEnabled ? "开启" : "关闭"}`,
          });
        });
        return {
          success: true,
          message:
            "通知通道配置已发布。短信需在服务商签名、模板和密钥审核齐备后才可发送；服务号仅可用于用户即时操作后的合规结果通知。",
        };
      }),
    inspectAliyunSmsNotificationReadiness: protectedProcedure
      .input(z.object({ eventCode: smsEventCode }))
      .query(async ({ ctx, input }) => {
        await assertSuperAdmin(ctx);
        const result = await inspectAliyunSmsReadiness(input.eventCode);
        const messageByReason: Record<typeof result.reason, string> = {
          ready: "阿里云短信配置完整，当前事件模板可进行测试发送。",
          database_unavailable: "数据库暂不可用，无法读取短信配置。",
          disabled: "短信总开关未启用。",
          provider_not_aliyun: "当前短信服务商不是阿里云短信。",
          module_disabled: "当前事件所属业务模块尚未启用短信通知。",
          template_unavailable: "当前事件尚未启用已审核的短信模板编码。",
          credentials_incomplete:
            "阿里云 AccessKey ID、AccessKey Secret 或短信签名尚未完整发布。",
          configuration_invalid: "短信配置格式无效，请重新保存通知通道配置。",
        };
        return {
          ready: result.ready,
          reason: result.reason,
          message: messageByReason[result.reason],
        };
      }),
    inspectAliyunSmsTemplateVariables: protectedProcedure
      .input(z.object({ eventCode: smsEventCode }))
      .query(async ({ ctx, input }) => {
        await assertSuperAdmin(ctx);
        const result = await inspectAliyunSmsTemplateVariableContract(
          input.eventCode
        );
        const messageByReason: Record<typeof result.reason, string> = {
          verified: "阿里云已审核通过，模板变量与当前业务事件完全一致。",
          configuration_not_ready:
            "当前事件尚未完成可发送配置，无法实查阿里云模板。",
          provider_rejected:
            "阿里云未返回可用模板详情，请检查模板编码和RAM读取权限。",
          template_not_approved: "该模板尚未审核通过，暂不可作为业务短信模板。",
          template_content_unavailable: "阿里云未返回模板正文，无法验证变量。",
          variable_contract_invalid:
            "模板变量与当前事件不一致，请按提示在阿里云新建或更新审核模板。",
          provider_request_failed:
            "查询阿里云模板失败，请检查网络、密钥权限和服务商状态。",
        };
        return {
          ...result,
          message: messageByReason[result.reason],
        };
      }),
    sendAliyunSmsNotificationTest: protectedProcedure
      .input(smsNotificationTestInput)
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const result = await sendAliyunSmsTest({
          actorUserId: admin.id,
          eventCode: input.eventCode,
          recipientPhone: input.recipientPhone,
        });
        const messageByReason: Record<typeof result.reason, string> = {
          accepted: "阿里云已受理测试短信，请留意测试手机是否收到。",
          recipient_phone_invalid: "测试手机号格式无效，未发送短信。",
          test_rate_limited:
            "为避免重复计费，同一管理员每 60 秒只能发送一次测试短信。",
          database_unavailable: "数据库暂不可用，未发送短信。",
          disabled: "短信总开关未启用，未发送短信。",
          provider_not_aliyun: "当前短信服务商不是阿里云短信，未发送短信。",
          module_disabled: "当前事件所属业务模块未启用短信通知，未发送短信。",
          template_unavailable:
            "当前事件未配置并启用审核通过的模板编码，未发送短信。",
          credentials_incomplete:
            "阿里云 AccessKey 或短信签名不完整，未发送短信。",
          configuration_invalid: "短信配置格式无效，未发送短信。",
          provider_rejected:
            "阿里云未受理本次测试短信，请根据服务商状态码检查模板、签名和权限。",
          delivery_failed:
            "测试短信请求失败，请检查阿里云密钥权限、网络和服务商状态。",
        };
        return {
          success: result.accepted,
          reason: result.reason,
          message: messageByReason[result.reason],
          providerCode: result.providerCode,
          auditLogId: result.auditLogId,
        };
      }),
    testOfficialAccountMessagePushConfiguration: protectedProcedure.mutation(
      async ({ ctx }) => {
        const admin = await assertSuperAdmin(ctx);
        const eventConfig = await loadPublishedOfficialAccountEventConfig();
        if (!eventConfig.config)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              "请先发布服务号 AppID、AppSecret、业务跳转地址和消息推送 Token",
          });
        const callbackUrl = buildOfficialAccountMessageCallbackUrl(
          eventConfig.config.appUrl
        );
        if (!callbackUrl)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              "公众号业务跳转地址不可用于消息推送，请先发布公开 HTTPS 地址",
          });
        const timestamp = String(Math.floor(Date.now() / 1000));
        const nonce = randomBytes(8).toString("hex");
        const echostr = randomBytes(10).toString("hex");
        const signature = createOfficialAccountEventSignature({
          token: eventConfig.config.eventToken,
          timestamp,
          nonce,
        });
        const verifyUrl = new URL(callbackUrl);
        verifyUrl.searchParams.set("signature", signature);
        verifyUrl.searchParams.set("timestamp", timestamp);
        verifyUrl.searchParams.set("nonce", nonce);
        verifyUrl.searchParams.set("echostr", echostr);
        const response = await fetch(verifyUrl, {
          method: "GET",
          redirect: "error",
          signal: AbortSignal.timeout(5_000),
        });
        const body = await response.text().catch(() => "");
        const success = response.status === 200 && body === echostr;
        const message = success
          ? "消息推送回调验签通过：合法签名返回 200 和 echostr"
          : `消息推送回调未通过：HTTP ${response.status}`;
        const dbForAudit = await getDb();
        if (dbForAudit)
          await dbForAudit.insert(auditLogs).values({
            userId: admin.id,
            module: "settings",
            action: "test_official_account_message_push_configuration",
            targetType: "official_account",
            targetId: "message_push",
            summary: message,
          });
        return { success, message, statusCode: response.status, callbackUrl };
      }
    ),
    getExternalAiConfiguration: protectedProcedure.query(async ({ ctx }) => {
      await assertSuperAdmin(ctx);
      const db = await getDb();
      if (!db)
        return {
          configured: false,
          enabled: false,
          baseUrl: "",
          model: "",
          apiKeyConfigured: false,
          apiKeyPreview: null,
        };
      const rows = await db
        .select({
          settingKey: systemSettings.settingKey,
          valueJson: systemSettings.valueJson,
          valuePreview: systemSettings.valuePreview,
          secretEncrypted: systemSettings.secretEncrypted,
          status: systemSettings.status,
        })
        .from(systemSettings)
        .where(
          inArray(
            systemSettings.settingKey,
            Object.values(EXTERNAL_AI_SETTING_KEYS)
          )
        );
      const byKey = new Map(rows.map(item => [item.settingKey, item]));
      const baseUrl =
        byKey.get(EXTERNAL_AI_SETTING_KEYS.baseUrl)?.valueJson ?? "";
      const model = byKey.get(EXTERNAL_AI_SETTING_KEYS.model)?.valueJson ?? "";
      const apiKey = byKey.get(EXTERNAL_AI_SETTING_KEYS.apiKey);
      return {
        configured: Boolean(baseUrl && model && apiKey?.secretEncrypted),
        enabled:
          byKey.get(EXTERNAL_AI_SETTING_KEYS.enabled)?.valueJson === "true",
        baseUrl,
        model,
        apiKeyConfigured: Boolean(apiKey?.secretEncrypted),
        apiKeyPreview: apiKey?.valuePreview ?? null,
      };
    }),
    /** 仅返回 OSS 状态与非敏感参数；AccessKey 明文和密文均不离开服务端。 */
    getAliyunOssPhotoStorageConfiguration: protectedProcedure.query(
      async ({ ctx }) => {
        await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db)
          return {
            configured: false,
            enabled: false,
            region: "",
            endpoint: "",
            bucket: "",
            objectPrefix: "photos",
            accessKeyIdConfigured: false,
            accessKeySecretConfigured: false,
            accessKeyIdPreview: null as string | null,
            accessKeySecretPreview: null as string | null,
          };
        const keys = Object.values(ALIYUN_OSS_PHOTO_STORAGE_SETTING_KEYS);
        const rows = await db
          .select({
            settingKey: systemSettings.settingKey,
            valueJson: systemSettings.valueJson,
            valuePreview: systemSettings.valuePreview,
            secretEncrypted: systemSettings.secretEncrypted,
          })
          .from(systemSettings)
          .where(
            and(
              eq(systemSettings.status, "published"),
              inArray(systemSettings.settingKey, keys)
            )
          );
        const byKey = new Map(rows.map(row => [row.settingKey, row]));
        const accessKeyId = byKey.get(
          ALIYUN_OSS_PHOTO_STORAGE_SETTING_KEYS.accessKeyId
        );
        const accessKeySecret = byKey.get(
          ALIYUN_OSS_PHOTO_STORAGE_SETTING_KEYS.accessKeySecret
        );
        const region =
          byKey.get(ALIYUN_OSS_PHOTO_STORAGE_SETTING_KEYS.region)?.valueJson ??
          "";
        const endpoint =
          byKey.get(ALIYUN_OSS_PHOTO_STORAGE_SETTING_KEYS.endpoint)
            ?.valueJson ?? "";
        const bucket =
          byKey.get(ALIYUN_OSS_PHOTO_STORAGE_SETTING_KEYS.bucket)?.valueJson ??
          "";
        const objectPrefix =
          byKey.get(ALIYUN_OSS_PHOTO_STORAGE_SETTING_KEYS.objectPrefix)
            ?.valueJson ?? "photos";
        return {
          configured: Boolean(
            region &&
              endpoint &&
              bucket &&
              objectPrefix &&
              accessKeyId?.secretEncrypted &&
              accessKeySecret?.secretEncrypted
          ),
          enabled:
            byKey.get(ALIYUN_OSS_PHOTO_STORAGE_SETTING_KEYS.enabled)
              ?.valueJson === "true",
          region,
          endpoint,
          bucket,
          objectPrefix,
          accessKeyIdConfigured: Boolean(accessKeyId?.secretEncrypted),
          accessKeySecretConfigured: Boolean(accessKeySecret?.secretEncrypted),
          accessKeyIdPreview: accessKeyId?.valuePreview ?? null,
          accessKeySecretPreview: accessKeySecret?.valuePreview ?? null,
        };
      }
    ),
    /** 保存 OSS 照片存储配置。密钥留空时保留密文，密钥本身不进入响应、列表或审计摘要。 */
    saveAliyunOssPhotoStorageConfiguration: protectedProcedure
      .input(aliyunOssPhotoStorageConfigurationInput)
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db) throw new Error("数据库连接暂不可用");
        let region: string;
        let endpoint: string;
        let bucket: string;
        let objectPrefix: string;
        try {
          region = normalizeAliyunOssRegion(input.region);
          endpoint = normalizeAliyunOssEndpoint(input.endpoint);
          bucket = normalizeAliyunOssBucket(input.bucket);
          objectPrefix = normalizeAliyunOssObjectPrefix(input.objectPrefix);
        } catch (error) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              error instanceof Error ? error.message : "阿里云 OSS 配置无效",
          });
        }
        const definitions = [
          {
            settingKey: ALIYUN_OSS_PHOTO_STORAGE_SETTING_KEYS.enabled,
            displayName: "启用阿里云 OSS 照片存储",
            value: String(input.enabled),
            isSensitive: false,
            remarks:
              "开启后仅 JPEG、PNG 照片写入私有 OSS；其他附件和备份保留原存储路径。",
          },
          {
            settingKey: ALIYUN_OSS_PHOTO_STORAGE_SETTING_KEYS.region,
            displayName: "阿里云 OSS 地域",
            value: region,
            isSensitive: false,
            remarks: "OSS Bucket 所在地域，使用 V4 签名。",
          },
          {
            settingKey: ALIYUN_OSS_PHOTO_STORAGE_SETTING_KEYS.endpoint,
            displayName: "阿里云 OSS Endpoint",
            value: endpoint,
            isSensitive: false,
            remarks: "仅允许公开 HTTPS OSS Endpoint，不可填写内网或本机地址。",
          },
          {
            settingKey: ALIYUN_OSS_PHOTO_STORAGE_SETTING_KEYS.bucket,
            displayName: "阿里云 OSS Bucket",
            value: bucket,
            isSensitive: false,
            remarks: "建议保持 Bucket 私有读，由服务端签发短期预览链接。",
          },
          {
            settingKey: ALIYUN_OSS_PHOTO_STORAGE_SETTING_KEYS.objectPrefix,
            displayName: "阿里云 OSS 照片对象前缀",
            value: objectPrefix,
            isSensitive: false,
            remarks: "仅作为照片对象目录前缀，不影响既有文件键。",
          },
          {
            settingKey: ALIYUN_OSS_PHOTO_STORAGE_SETTING_KEYS.accessKeyId,
            displayName: "阿里云 OSS AccessKey ID",
            value: input.accessKeyId,
            isSensitive: true,
            remarks:
              "仅服务端 AES-GCM 加密托管；页面、审计与版本历史不展示明文。",
          },
          {
            settingKey: ALIYUN_OSS_PHOTO_STORAGE_SETTING_KEYS.accessKeySecret,
            displayName: "阿里云 OSS AccessKey Secret",
            value: input.accessKeySecret.trim(),
            isSensitive: true,
            remarks:
              "仅服务端 AES-GCM 加密托管；页面、审计与版本历史不展示明文。",
          },
        ] as const;
        const existingRows = await db
          .select()
          .from(systemSettings)
          .where(
            inArray(
              systemSettings.settingKey,
              definitions.map(item => item.settingKey)
            )
          );
        const existingByKey = new Map(
          existingRows.map(item => [item.settingKey, item])
        );
        for (const definition of definitions) {
          if (
            definition.isSensitive &&
            !definition.value &&
            !existingByKey.get(definition.settingKey)?.secretEncrypted
          ) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: `首次配置必须填写${definition.displayName}`,
            });
          }
        }
        await db.transaction(async tx => {
          for (const definition of definitions) {
            const existing = existingByKey.get(definition.settingKey);
            const preserveExistingSecret =
              definition.isSensitive && !definition.value;
            const next = {
              category: "文档影像",
              displayName: definition.displayName,
              valueJson: definition.isSensitive ? null : definition.value,
              secretEncrypted: definition.isSensitive
                ? preserveExistingSecret
                  ? (existing?.secretEncrypted ?? null)
                  : encryptSecret(definition.value)
                : null,
              valuePreview: definition.isSensitive
                ? preserveExistingSecret
                  ? (existing?.valuePreview ?? null)
                  : maskSecret(definition.value)
                : definition.value.slice(0, 256),
              isSensitive: definition.isSensitive,
              status: "published" as const,
              publishedAt: new Date(),
              remarks: definition.remarks,
              updatedBy: admin.id,
            };
            if (existing) {
              const nextVersion = existing.version + 1;
              const writeResult = await tx
                .update(systemSettings)
                .set({ ...next, version: nextVersion })
                .where(
                  and(
                    eq(systemSettings.id, existing.id),
                    eq(systemSettings.version, existing.version)
                  )
                );
              assertVersionedSettingWrite(writeResult);
              await tx.insert(configPublishLogs).values({
                settingId: existing.id,
                operation: "publish",
                version: nextVersion,
                operatorId: admin.id,
                snapshotJson: JSON.stringify({
                  settingKey: existing.settingKey,
                  valuePreview: existing.valuePreview,
                  isSensitive: existing.isSensitive,
                }),
              });
            } else {
              const created = await tx.insert(systemSettings).values({
                settingKey: definition.settingKey,
                version: 1,
                ...next,
              });
              const settingId = Number(
                (created[0] as { insertId?: number } | undefined)?.insertId ?? 0
              );
              if (settingId)
                await tx.insert(configPublishLogs).values({
                  settingId,
                  operation: "publish",
                  version: 1,
                  operatorId: admin.id,
                  snapshotJson: null,
                });
            }
          }
          await tx.insert(auditLogs).values({
            userId: admin.id,
            module: "settings",
            action: "save_aliyun_oss_photo_storage_configuration",
            targetType: "photo_storage",
            targetId: "aliyun_oss",
            summary: `阿里云 OSS 照片存储配置已发布：${input.enabled ? "启用" : "停用"}；密钥不写入审计摘要`,
          });
        });
        return {
          success: true,
          message: input.enabled
            ? "阿里云 OSS 照片存储已启用；后续新上传的 JPEG/PNG 照片将写入配置 Bucket。"
            : "阿里云 OSS 配置已保存但处于停用状态；新照片继续使用既有存储路径。",
        };
      }),
    /** 仅通过读取保留探测对象元数据核验 OSS；不会创建、覆盖或删除业务照片。 */
    testAliyunOssPhotoStorageConnection: protectedProcedure.mutation(
      async ({ ctx }) => {
        const admin = await assertSuperAdmin(ctx);
        const result = await testAliyunOssPhotoStorageConnection();
        const db = await getDb();
        if (db) {
          await db.insert(auditLogs).values({
            userId: admin.id,
            module: "settings",
            action: "test_aliyun_oss_photo_storage_connection",
            targetType: "photo_storage",
            targetId: "aliyun_oss",
            summary: `阿里云 OSS 照片存储连接校验：${result.success ? "通过" : "未通过"}（${result.code}）；未读写业务照片，密钥不写入审计摘要`,
          });
        }
        return result;
      }
    ),
    saveExternalAiConfiguration: protectedProcedure
      .input(externalAiApiConfigurationInput)
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db) throw new Error("数据库连接暂不可用");
        const baseUrl = normalizeExternalAiBaseUrl(input.baseUrl);
        const model = normalizeExternalAiModel(input.model);
        const definitions = [
          {
            settingKey: EXTERNAL_AI_SETTING_KEYS.baseUrl,
            displayName: "外部 AI API 基础地址",
            value: baseUrl,
            isSensitive: false,
            remarks: "兼容 OpenAI Chat Completions 的公开 HTTPS API 基础地址。",
          },
          {
            settingKey: EXTERNAL_AI_SETTING_KEYS.apiKey,
            displayName: "外部 AI API Key",
            value: input.apiKey.trim(),
            isSensitive: true,
            remarks: "外部 AI API Key；仅服务端 AES-GCM 加密托管。",
          },
          {
            settingKey: EXTERNAL_AI_SETTING_KEYS.model,
            displayName: "外部 AI 模型名称",
            value: model,
            isSensitive: false,
            remarks: "风险管理摘要使用的兼容 OpenAI 模型名称。",
          },
          {
            settingKey: EXTERNAL_AI_SETTING_KEYS.enabled,
            displayName: "启用外部 AI",
            value: input.enabled ? "true" : "false",
            isSensitive: false,
            remarks: "启用时风险管理摘要优先调用外部 AI；失败自动回退。",
          },
        ] as const;
        const existingRows = await db
          .select()
          .from(systemSettings)
          .where(
            inArray(
              systemSettings.settingKey,
              definitions.map(item => item.settingKey)
            )
          );
        const existingByKey = new Map(
          existingRows.map(item => [item.settingKey, item])
        );
        const existingSecret = existingByKey.get(
          EXTERNAL_AI_SETTING_KEYS.apiKey
        )?.secretEncrypted;
        if (!input.apiKey.trim() && !existingSecret)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "首次配置必须填写外部 AI API Key",
          });
        await db.transaction(async tx => {
          for (const definition of definitions) {
            const existing = existingByKey.get(definition.settingKey);
            const preserveExistingSecret =
              definition.isSensitive && !definition.value;
            const secretEncrypted = definition.isSensitive
              ? preserveExistingSecret
                ? existing?.secretEncrypted
                : encryptSecret(definition.value)
              : null;
            if (definition.isSensitive && !secretEncrypted)
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: "AI API Key 配置不完整",
              });
            if (existing) {
              const nextVersion = existing.version + 1;
              const writeResult = await tx
                .update(systemSettings)
                .set({
                  category: "AI 服务",
                  displayName: definition.displayName,
                  valueJson: definition.isSensitive ? null : definition.value,
                  secretEncrypted,
                  valuePreview: definition.isSensitive
                    ? preserveExistingSecret
                      ? existing.valuePreview
                      : maskSecret(definition.value)
                    : definition.value.slice(0, 256),
                  isSensitive: definition.isSensitive,
                  status: "published",
                  version: nextVersion,
                  publishedAt: new Date(),
                  remarks: definition.remarks,
                  updatedBy: admin.id,
                })
                .where(
                  and(
                    eq(systemSettings.id, existing.id),
                    eq(systemSettings.version, existing.version)
                  )
                );
              assertVersionedSettingWrite(writeResult);
              await tx.insert(configPublishLogs).values({
                settingId: existing.id,
                operation: "publish",
                version: nextVersion,
                operatorId: admin.id,
                snapshotJson: JSON.stringify({
                  category: existing.category,
                  settingKey: existing.settingKey,
                  displayName: existing.displayName,
                  valueJson: existing.valueJson,
                  secretEncrypted: existing.secretEncrypted,
                  valuePreview: existing.valuePreview,
                  isSensitive: existing.isSensitive,
                  remarks: existing.remarks,
                }),
              });
            } else {
              await tx.insert(systemSettings).values({
                category: "AI 服务",
                settingKey: definition.settingKey,
                displayName: definition.displayName,
                valueJson: definition.isSensitive ? null : definition.value,
                secretEncrypted,
                valuePreview: definition.isSensitive
                  ? maskSecret(definition.value)
                  : definition.value.slice(0, 256),
                isSensitive: definition.isSensitive,
                status: "published",
                publishedAt: new Date(),
                remarks: definition.remarks,
                updatedBy: admin.id,
              });
            }
          }
          await tx.insert(auditLogs).values({
            userId: admin.id,
            module: "settings",
            action: "save_external_ai_configuration",
            targetType: "external_ai",
            targetId: "configuration_bundle",
            summary: `外部 AI API 配置已保存：${input.enabled ? "启用" : "停用"}，模型 ${model}`,
          });
        });
        return { success: true };
      }),
    testExternalAiConfiguration: protectedProcedure.mutation(
      async ({ ctx }) => {
        const admin = await assertSuperAdmin(ctx);
        const configuration = await getPublishedExternalAiConfiguration();
        if (!configuration)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "请先完整保存外部 AI API 地址、密钥和模型",
          });
        await testExternalAiConnection(configuration);
        const db = await getDb();
        if (db)
          await db.insert(auditLogs).values({
            userId: admin.id,
            module: "settings",
            action: "test_external_ai_configuration",
            targetType: "external_ai",
            targetId: "configuration_bundle",
            summary: `外部 AI API 连接校验通过：${configuration.baseUrl}，模型 ${configuration.model}`,
          });
        return {
          success: true,
          message: "已成功连接 AI API 的模型目录端点；未发送任何项目业务数据。",
        };
      }
    ),
    /** 发票核验配置视图：仅返回掩码预览，密钥明文和密文均不离开服务端。 */
    getInvoiceVerificationConfiguration: protectedProcedure.query(
      async ({ ctx }) => {
        await assertSuperAdmin(ctx);
        return getInvoiceVerificationConfigurationView();
      }
    ),
    /** 保存发票自动核验开关、服务商与密钥；只写入所选服务商的密钥行。 */
    saveInvoiceVerificationConfiguration: protectedProcedure
      .input(invoiceVerificationConfigurationInput)
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db) throw new Error("数据库连接暂不可用");
        const provider = input.provider;
        const providerName = provider === "aliyun" ? "阿里云 OCR" : "腾讯云 OCR";
        const region = normalizeTencentRegion(input.tencentRegion);
        const definitions: Array<{
          settingKey: string;
          displayName: string;
          value: string;
          isSensitive: boolean;
          remarks: string;
        }> = [
          {
            settingKey: INVOICE_VERIFICATION_SETTING_KEYS.provider,
            displayName: "发票核验服务商",
            value: provider,
            isSensitive: false,
            remarks: "发票自动核验使用的服务商：aliyun（阿里云 OCR）或 tencent（腾讯云 OCR）。",
          },
          {
            settingKey: INVOICE_VERIFICATION_SETTING_KEYS.enabled,
            displayName: "启用发票自动核验",
            value: input.enabled ? "true" : "false",
            isSensitive: false,
            remarks: "开启后，新登记且待核验的发票原件将自动调用所选服务商核验；失败自动回落人工。",
          },
        ];
        if (provider === "aliyun") {
          definitions.push(
            {
              settingKey:
                INVOICE_VERIFICATION_SETTING_KEYS.aliyunAccessKeyId,
              displayName: "阿里云 AccessKey ID",
              value: input.aliyunAccessKeyId.trim(),
              isSensitive: true,
              remarks: "阿里云 OCR 发票核验 AccessKey ID；仅服务端 AES-GCM 加密托管。",
            },
            {
              settingKey:
                INVOICE_VERIFICATION_SETTING_KEYS.aliyunAccessKeySecret,
              displayName: "阿里云 AccessKey Secret",
              value: input.aliyunAccessKeySecret,
              isSensitive: true,
              remarks: "阿里云 OCR 发票核验 AccessKey Secret；仅服务端 AES-GCM 加密托管。",
            }
          );
        } else {
          definitions.push(
            {
              settingKey: INVOICE_VERIFICATION_SETTING_KEYS.tencentSecretId,
              displayName: "腾讯云 SecretId",
              value: input.tencentSecretId.trim(),
              isSensitive: true,
              remarks: "腾讯云 OCR 发票核验 SecretId；仅服务端 AES-GCM 加密托管。",
            },
            {
              settingKey: INVOICE_VERIFICATION_SETTING_KEYS.tencentSecretKey,
              displayName: "腾讯云 SecretKey",
              value: input.tencentSecretKey,
              isSensitive: true,
              remarks: "腾讯云 OCR 发票核验 SecretKey；仅服务端 AES-GCM 加密托管。",
            },
            {
              settingKey: INVOICE_VERIFICATION_SETTING_KEYS.tencentRegion,
              displayName: "腾讯云 Region",
              value: region,
              isSensitive: false,
              remarks: "腾讯云 OCR 调用地域，默认 ap-guangzhou。",
            }
          );
        }
        const existingRows = await db
          .select()
          .from(systemSettings)
          .where(
            inArray(
              systemSettings.settingKey,
              definitions.map(item => item.settingKey)
            )
          );
        const existingByKey = new Map(
          existingRows.map(item => [item.settingKey, item])
        );
        for (const definition of definitions) {
          if (!definition.isSensitive) continue;
          const existing = existingByKey.get(definition.settingKey);
          if (!definition.value.trim() && !existing?.secretEncrypted)
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: `首次配置必须填写${definition.displayName}`,
            });
        }
        await db.transaction(async tx => {
          for (const definition of definitions) {
            const existing = existingByKey.get(definition.settingKey);
            const preserveExistingSecret =
              definition.isSensitive && !definition.value.trim();
            const secretEncrypted = definition.isSensitive
              ? preserveExistingSecret
                ? existing?.secretEncrypted
                : encryptSecret(definition.value.trim())
              : null;
            if (definition.isSensitive && !secretEncrypted)
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: `${definition.displayName} 配置不完整`,
              });
            if (existing) {
              const nextVersion = existing.version + 1;
              const writeResult = await tx
                .update(systemSettings)
                .set({
                  category: "发票核验",
                  displayName: definition.displayName,
                  valueJson: definition.isSensitive ? null : definition.value,
                  secretEncrypted,
                  valuePreview: definition.isSensitive
                    ? preserveExistingSecret
                      ? existing.valuePreview
                      : maskSecret(definition.value.trim())
                    : definition.value.slice(0, 256),
                  isSensitive: definition.isSensitive,
                  status: "published",
                  version: nextVersion,
                  publishedAt: new Date(),
                  remarks: definition.remarks,
                  updatedBy: admin.id,
                })
                .where(
                  and(
                    eq(systemSettings.id, existing.id),
                    eq(systemSettings.version, existing.version)
                  )
                );
              assertVersionedSettingWrite(writeResult);
              await tx.insert(configPublishLogs).values({
                settingId: existing.id,
                operation: "publish",
                version: nextVersion,
                operatorId: admin.id,
                snapshotJson: JSON.stringify({
                  category: existing.category,
                  settingKey: existing.settingKey,
                  displayName: existing.displayName,
                  valueJson: existing.valueJson,
                  secretEncrypted: existing.secretEncrypted,
                  valuePreview: existing.valuePreview,
                  isSensitive: existing.isSensitive,
                  remarks: existing.remarks,
                }),
              });
            } else {
              await tx.insert(systemSettings).values({
                category: "发票核验",
                settingKey: definition.settingKey,
                displayName: definition.displayName,
                valueJson: definition.isSensitive ? null : definition.value,
                secretEncrypted,
                valuePreview: definition.isSensitive
                  ? maskSecret(definition.value.trim())
                  : definition.value.slice(0, 256),
                isSensitive: definition.isSensitive,
                status: "published",
                publishedAt: new Date(),
                remarks: definition.remarks,
                updatedBy: admin.id,
              });
            }
          }
          await tx.insert(auditLogs).values({
            userId: admin.id,
            module: "settings",
            action: "save_invoice_verification_configuration",
            targetType: "invoice_verification",
            targetId: "configuration_bundle",
            summary: `发票自动核验配置已保存：${providerName}，${input.enabled ? "已开启自动核验" : "已关闭自动核验"}`,
          });
        });
        return {
          success: true,
          message: `发票核验配置已加密保存：${providerName}，${input.enabled ? "自动核验已开启" : "自动核验已关闭"}`,
        };
      }),
    /** 连接测试只触发参数校验，不发起计费查验。 */
    testInvoiceVerificationConfiguration: protectedProcedure.mutation(
      async ({ ctx }) => {
        const admin = await assertSuperAdmin(ctx);
        const configuration =
          await getPublishedInvoiceVerificationConfiguration();
        if (!configuration)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "请先完整保存所选服务商的发票核验密钥",
          });
        const result =
          await testInvoiceVerificationConnection(configuration);
        const db = await getDb();
        if (db)
          await db.insert(auditLogs).values({
            userId: admin.id,
            module: "settings",
            action: "test_invoice_verification_configuration",
            targetType: "invoice_verification",
            targetId: configuration.provider,
            summary: `发票核验接口连接校验通过：${configuration.provider === "aliyun" ? "阿里云 OCR" : "腾讯云 OCR"}`,
          });
        return { success: true, message: result.message };
      }
    ),
    /** 腾讯位置服务地图选点与地理编码配置视图：仅返回掩码预览，不返回明文或密文。 */
    getMapServiceConfiguration: protectedProcedure.query(async ({ ctx }) => {
      await assertSuperAdmin(ctx);
      return getTencentMapConfigurationView();
    }),
    /** 保存腾讯位置服务 Key 与可选签名密钥 SK。 */
    saveMapServiceConfiguration: protectedProcedure
      .input(tencentMapConfigurationInput)
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db) throw new Error("数据库连接暂不可用");
        const existingRows = await db
          .select()
          .from(systemSettings)
          .where(
            inArray(systemSettings.settingKey, [
              TENCENT_MAP_SETTING_KEYS.enabled,
              TENCENT_MAP_SETTING_KEYS.apiKey,
              TENCENT_MAP_SETTING_KEYS.secretKey,
            ])
          );
        const existingByKey = new Map(
          existingRows.map(item => [item.settingKey, item])
        );
        const existingApiKey = existingByKey.get(TENCENT_MAP_SETTING_KEYS.apiKey);
        if (!input.apiKey.trim() && !existingApiKey?.secretEncrypted) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "首次配置必须填写腾讯位置服务 Key",
          });
        }
        const definitions: Array<{
          settingKey: string;
          displayName: string;
          value: string;
          isSensitive: boolean;
          clear?: boolean;
          remarks: string;
        }> = [
          {
            settingKey: TENCENT_MAP_SETTING_KEYS.enabled,
            displayName: "启用腾讯地图选点与地址解析",
            value: input.enabled ? "true" : "false",
            isSensitive: false,
            remarks: "开启后，装卸土点地图选点与中文地址解析通过服务端安全代理调用腾讯位置服务。",
          },
          {
            settingKey: TENCENT_MAP_SETTING_KEYS.apiKey,
            displayName: "腾讯位置服务 Key",
            value: input.apiKey.trim(),
            isSensitive: true,
            remarks: "腾讯位置服务应用 Key；仅服务端 AES-GCM 加密托管，前端通过 /_TMapService 代理无密钥访问。",
          },
          {
            settingKey: TENCENT_MAP_SETTING_KEYS.secretKey,
            displayName: "腾讯位置服务签名校验 SecretKey（SK）",
            value: input.secretKey.trim(),
            isSensitive: true,
            clear: input.clearSecretKey,
            remarks: "可选；若在腾讯位置服务控制台开启签名校验（SK），填入对应 SecretKey。",
          },
        ];
        await db.transaction(async tx => {
          for (const definition of definitions) {
            const existing = existingByKey.get(definition.settingKey);
            if (
              definition.settingKey === TENCENT_MAP_SETTING_KEYS.secretKey &&
              !definition.clear &&
              !definition.value &&
              !existing?.secretEncrypted
            ) {
              continue;
            }
            const preserveExistingSecret =
              definition.isSensitive &&
              !definition.clear &&
              !definition.value;
            const secretEncrypted = definition.isSensitive
              ? definition.clear
                ? null
                : preserveExistingSecret
                  ? (existing?.secretEncrypted ?? null)
                  : encryptSecret(definition.value)
              : null;
            const valuePreview = definition.isSensitive
              ? definition.clear
                ? null
                : preserveExistingSecret
                  ? (existing?.valuePreview ?? null)
                  : maskSecret(definition.value)
              : definition.value.slice(0, 256);
            if (existing) {
              const nextVersion = existing.version + 1;
              const writeResult = await tx
                .update(systemSettings)
                .set({
                  category: "地图服务",
                  displayName: definition.displayName,
                  valueJson: definition.isSensitive ? null : definition.value,
                  secretEncrypted,
                  valuePreview,
                  isSensitive: definition.isSensitive,
                  status: "published",
                  version: nextVersion,
                  publishedAt: new Date(),
                  remarks: definition.remarks,
                  updatedBy: admin.id,
                })
                .where(
                  and(
                    eq(systemSettings.id, existing.id),
                    eq(systemSettings.version, existing.version)
                  )
                );
              assertVersionedSettingWrite(writeResult);
              await tx.insert(configPublishLogs).values({
                settingId: existing.id,
                operation: "publish",
                version: nextVersion,
                operatorId: admin.id,
                snapshotJson: JSON.stringify({
                  category: existing.category,
                  settingKey: existing.settingKey,
                  displayName: existing.displayName,
                  valuePreview: existing.valuePreview,
                  isSensitive: existing.isSensitive,
                }),
              });
            } else if (!definition.clear) {
              await tx.insert(systemSettings).values({
                category: "地图服务",
                settingKey: definition.settingKey,
                displayName: definition.displayName,
                valueJson: definition.isSensitive ? null : definition.value,
                secretEncrypted,
                valuePreview,
                isSensitive: definition.isSensitive,
                status: "published",
                publishedAt: new Date(),
                remarks: definition.remarks,
                updatedBy: admin.id,
              });
            }
          }
          await tx.insert(auditLogs).values({
            userId: admin.id,
            module: "settings",
            action: "save_map_service_configuration",
            targetType: "map_service",
            targetId: "tencent_lbs",
            summary: `腾讯位置服务配置已保存：${input.enabled ? "已启用地图选点与地址解析" : "已停用"}`,
          });
        });
        return {
          success: true,
          message: "腾讯位置服务配置已加密保存，装卸土点地图选点与地址解析已更新。",
        };
      }),
    /** 测试已保存的腾讯位置服务 Key 与签名是否联通。 */
    testMapServiceConfiguration: protectedProcedure.mutation(async ({ ctx }) => {
      const admin = await assertSuperAdmin(ctx);
      const configuration = await getPublishedTencentMapConfiguration();
      if (!configuration?.apiKey) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "请先保存并启用腾讯位置服务 Key",
        });
      }
      const result = await testTencentMapConnection(configuration);
      const db = await getDb();
      if (db) {
        await db.insert(auditLogs).values({
          userId: admin.id,
          module: "settings",
          action: "test_map_service_configuration",
          targetType: "map_service",
          targetId: "tencent_lbs",
          summary: "腾讯位置服务连接校验通过",
        });
      }
      return { success: true, message: result.message };
    }),
    /** 统一控制所有“上级主管审核”业务节点；不替代会计审核、付款、收入确认和终态锁定。 */
    setSupervisorReviewAutoApprove: protectedProcedure
      .input(z.object({ enabled: z.boolean() }))
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db) throw new Error("数据库连接暂不可用");
        const [existing] = await db
          .select()
          .from(systemSettings)
          .where(
            eq(
              systemSettings.settingKey,
              SUPERVISOR_REVIEW_AUTO_APPROVE_SETTING_KEY
            )
          )
          .limit(1);
        const value = input.enabled ? "true" : "false";
        const displayName = "上级主管审核自动通过";
        const remarks =
          "开启后仅自动通过配置为上级主管审核的业务节点；会计审核、付款、收入确认和终态锁定仍按原状态机与职责分离规则办理。";
        await db.transaction(async tx => {
          if (existing) {
            const nextVersion = existing.version + 1;
            const writeResult = await tx
              .update(systemSettings)
              .set({
                category: "业务审批",
                displayName,
                valueJson: value,
                valuePreview: input.enabled
                  ? "开启：上级主管审核节点自动通过"
                  : "关闭：需上级主管人工审核",
                isSensitive: false,
                status: "published",
                version: nextVersion,
                publishedAt: new Date(),
                remarks,
                updatedBy: admin.id,
              })
              .where(
                and(
                  eq(systemSettings.id, existing.id),
                  eq(systemSettings.version, existing.version)
                )
              );
            assertVersionedSettingWrite(writeResult);
            await tx.insert(configPublishLogs).values({
              settingId: existing.id,
              operation: "publish",
              version: nextVersion,
              operatorId: admin.id,
              snapshotJson: JSON.stringify({
                category: existing.category,
                settingKey: existing.settingKey,
                displayName: existing.displayName,
                valueJson: existing.valueJson,
                valuePreview: existing.valuePreview,
                isSensitive: existing.isSensitive,
                remarks: existing.remarks,
              }),
            });
          } else {
            const result = await tx.insert(systemSettings).values({
              category: "业务审批",
              settingKey: SUPERVISOR_REVIEW_AUTO_APPROVE_SETTING_KEY,
              displayName,
              valueJson: value,
              valuePreview: input.enabled
                ? "开启：上级主管审核节点自动通过"
                : "关闭：需上级主管人工审核",
              isSensitive: false,
              status: "published",
              version: 1,
              publishedAt: new Date(),
              remarks,
              updatedBy: admin.id,
            });
            const settingId = Number(
              (result[0] as { insertId?: number } | undefined)?.insertId ?? 0
            );
            if (settingId)
              await tx.insert(configPublishLogs).values({
                settingId,
                operation: "publish",
                version: 1,
                operatorId: admin.id,
                snapshotJson: null,
              });
          }
          await tx.insert(auditLogs).values({
            userId: admin.id,
            module: "settings",
            action: "set_supervisor_review_auto_approve",
            targetType: "setting",
            targetId: SUPERVISOR_REVIEW_AUTO_APPROVE_SETTING_KEY,
            summary: input.enabled
              ? "开启统一上级主管审核自动通过"
              : "关闭统一上级主管审核自动通过，后续业务需人工主管审核",
          });
        });
        return { success: true, enabled: input.enabled };
      }),
    saveDraft: protectedProcedure
      .input(
        z.object({
          id: z.number().int().positive().optional(),
          expectedVersion: z.number().int().positive().optional(),
          category: z.string().min(2).max(64),
          settingKey: z.string().regex(/^[A-Z0-9_:.\-]+$/),
          displayName: z.string().min(2).max(128),
          value: z.string().max(50000),
          isSensitive: z.boolean(),
          remarks: z.string().max(2000).nullable().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db) throw new Error("数据库连接暂不可用");
        assertSupportedSettingKey(input.settingKey);
        if (input.settingKey === ATTENDANCE_DEVICE_LIMIT_SETTING_KEY) {
          const normalized = Number.parseInt(input.value.trim(), 10);
          if (
            !/^\d+$/.test(input.value.trim()) ||
            normalized < 1 ||
            normalized > MAX_ATTENDANCE_DEVICE_LIMIT ||
            normalizeAttendanceDeviceLimit(input.value.trim()) !== normalized
          ) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: `考勤设备绑定上限必须是1至${MAX_ATTENDANCE_DEVICE_LIMIT}之间的整数`,
            });
          }
        }
        if (requiresSecretStorage(input.settingKey) && !input.isSensitive) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "API 密钥、令牌和密码类配置必须勾选“加密托管”",
          });
        }
        assertOfficialAccountSettingContract(input);
        if (
          input.settingKey === IDENTITY_PROVIDER_RECOVERY_URL_KEY &&
          input.isSensitive
        ) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              "身份恢复地址必须以公开 HTTPS 配置保存，不得作为密码或密钥加密托管",
          });
        }

        const hasSubmittedValue = input.value.trim().length > 0;
        if (input.id) {
          if (!input.expectedVersion)
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "编辑既有配置必须携带当前版本号",
            });
          const [existing] = await db
            .select()
            .from(systemSettings)
            .where(eq(systemSettings.id, input.id))
            .limit(1);
          if (!existing)
            throw new TRPCError({ code: "NOT_FOUND", message: "配置项不存在" });
          assertExpectedSettingVersion(existing.version, input.expectedVersion);
          if (existing.settingKey !== input.settingKey)
            throw new TRPCError({
              code: "BAD_REQUEST",
              message:
                "既有配置键不允许直接修改；如需变更标识，请新建配置后删除旧项",
            });
          if (existing.isSensitive !== input.isSensitive)
            throw new TRPCError({
              code: "BAD_REQUEST",
              message:
                "既有配置的敏感等级不允许直接变更；请新建替代配置后删除旧项",
            });

          assertSupportedSettingKey(existing.settingKey);
          const preserveExistingSecret =
            existing.isSensitive && !hasSubmittedValue;
          if (!preserveExistingSecret && !hasSubmittedValue)
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "请填写配置值；敏感配置仅可在保留现有密文时留空",
            });
          if (preserveExistingSecret && !existing.secretEncrypted)
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "现有敏感配置缺少可用密文，请重新输入完整配置值",
            });
          let normalizedValue = input.value;
          if (
            input.settingKey === IDENTITY_PROVIDER_RECOVERY_URL_KEY &&
            !preserveExistingSecret
          ) {
            try {
              normalizedValue = normalizeIdentityRecoveryUrl(input.value);
            } catch {
              throw new TRPCError({
                code: "BAD_REQUEST",
                message:
                  "身份恢复地址必须是公开 HTTPS 地址，且不得包含账号、密码、内网或本机地址",
              });
            }
          }
          const payload = {
            category: input.category,
            settingKey: input.settingKey,
            displayName: input.displayName,
            valueJson: input.isSensitive ? null : normalizedValue,
            secretEncrypted: input.isSensitive
              ? preserveExistingSecret
                ? existing.secretEncrypted
                : encryptSecret(normalizedValue)
              : null,
            valuePreview: input.isSensitive
              ? preserveExistingSecret
                ? existing.valuePreview
                : maskSecret(normalizedValue)
              : normalizedValue.slice(0, 256),
            isSensitive: input.isSensitive,
            status: "draft" as const,
            remarks: input.remarks ?? null,
            updatedBy: admin.id,
          };
          const nextVersion = existing.version + 1;
          const writeResult = await db
            .update(systemSettings)
            .set({ ...payload, version: nextVersion })
            .where(
              and(
                eq(systemSettings.id, input.id),
                eq(systemSettings.version, input.expectedVersion)
              )
            );
          assertVersionedSettingWrite(writeResult);
          const snapshot = {
            category: existing.category,
            settingKey: existing.settingKey,
            displayName: existing.displayName,
            valueJson: existing.valueJson,
            secretEncrypted: existing.secretEncrypted,
            valuePreview: existing.valuePreview,
            isSensitive: existing.isSensitive,
            remarks: existing.remarks,
          };
          await db.insert(configPublishLogs).values({
            settingId: input.id,
            operation: "update",
            version: nextVersion,
            operatorId: admin.id,
            snapshotJson: JSON.stringify(snapshot),
          });
          await db.insert(auditLogs).values({
            userId: admin.id,
            module: "settings",
            action: "save_draft",
            targetType: "setting",
            targetId: input.settingKey,
            summary: `保存配置草稿：${input.displayName}（v${nextVersion}）`,
          });
          return { success: true, version: nextVersion };
        }

        if (!hasSubmittedValue)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "新建配置必须填写配置值",
          });
        let normalizedValue = input.value;
        if (input.settingKey === IDENTITY_PROVIDER_RECOVERY_URL_KEY) {
          try {
            normalizedValue = normalizeIdentityRecoveryUrl(input.value);
          } catch {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message:
                "身份恢复地址必须是公开 HTTPS 地址，且不得包含账号、密码、内网或本机地址",
            });
          }
        }
        await db.insert(systemSettings).values({
          category: input.category,
          settingKey: input.settingKey,
          displayName: input.displayName,
          valueJson: input.isSensitive ? null : normalizedValue,
          secretEncrypted: input.isSensitive
            ? encryptSecret(normalizedValue)
            : null,
          valuePreview: input.isSensitive
            ? maskSecret(normalizedValue)
            : normalizedValue.slice(0, 256),
          isSensitive: input.isSensitive,
          status: "draft",
          remarks: input.remarks ?? null,
          updatedBy: admin.id,
        });
        await db.insert(auditLogs).values({
          userId: admin.id,
          module: "settings",
          action: "save_draft",
          targetType: "setting",
          targetId: input.settingKey,
          summary: `保存配置草稿：${input.displayName}`,
        });
        return { success: true };
      }),
    publish: protectedProcedure
      .input(
        z.object({
          id: z.number().int().positive(),
          expectedVersion: z.number().int().positive(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db) throw new Error("数据库连接暂不可用");
        const existing = await db
          .select()
          .from(systemSettings)
          .where(eq(systemSettings.id, input.id))
          .limit(1);
        if (existing.length === 0) throw new Error("配置项不存在");
        assertSupportedSettingKey(existing[0]!.settingKey);
        assertExpectedSettingVersion(
          existing[0]!.version,
          input.expectedVersion
        );
        const nextVersion = existing[0]!.version + 1;
        const writeResult = await db
          .update(systemSettings)
          .set({
            status: "published",
            version: nextVersion,
            publishedAt: new Date(),
            updatedBy: admin.id,
          })
          .where(
            and(
              eq(systemSettings.id, input.id),
              eq(systemSettings.version, input.expectedVersion)
            )
          );
        assertVersionedSettingWrite(writeResult);
        // 发布快照仅供服务端回滚使用；敏感密文可在数据库中留存，但不会从任何接口回传。
        const snapshot = {
          category: existing[0]!.category,
          settingKey: existing[0]!.settingKey,
          displayName: existing[0]!.displayName,
          valueJson: existing[0]!.valueJson,
          secretEncrypted: existing[0]!.secretEncrypted,
          valuePreview: existing[0]!.valuePreview,
          isSensitive: existing[0]!.isSensitive,
          remarks: existing[0]!.remarks,
        };
        await db.insert(configPublishLogs).values({
          settingId: input.id,
          operation: "publish",
          version: nextVersion,
          operatorId: admin.id,
          snapshotJson: JSON.stringify(snapshot),
        });
        await db.insert(auditLogs).values({
          userId: admin.id,
          module: "settings",
          action: "publish",
          targetType: "setting",
          targetId: String(input.id),
          summary: `发布配置：${existing[0]!.displayName}`,
        });
        return { success: true, version: nextVersion };
      }),
    /** 显式停用配置而不删除密文和版本历史，支持紧急止损与后续可审计恢复。 */
    disable: protectedProcedure
      .input(
        z.object({
          id: z.number().int().positive(),
          expectedVersion: z.number().int().positive(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db) throw new Error("数据库连接暂不可用");
        const [existing] = await db
          .select()
          .from(systemSettings)
          .where(eq(systemSettings.id, input.id))
          .limit(1);
        if (!existing)
          throw new TRPCError({ code: "NOT_FOUND", message: "配置项不存在" });
        assertSupportedSettingKey(existing.settingKey);
        assertExpectedSettingVersion(existing.version, input.expectedVersion);
        const nextVersion = existing.version + 1;
        const writeResult = await db
          .update(systemSettings)
          .set({
            status: "disabled",
            version: nextVersion,
            updatedBy: admin.id,
          })
          .where(
            and(
              eq(systemSettings.id, input.id),
              eq(systemSettings.version, input.expectedVersion)
            )
          );
        assertVersionedSettingWrite(writeResult);
        const snapshot = {
          category: existing.category,
          settingKey: existing.settingKey,
          displayName: existing.displayName,
          valueJson: existing.valueJson,
          secretEncrypted: existing.secretEncrypted,
          valuePreview: existing.valuePreview,
          isSensitive: existing.isSensitive,
          remarks: existing.remarks,
        };
        await db.insert(configPublishLogs).values({
          settingId: existing.id,
          operation: "disable",
          version: nextVersion,
          operatorId: admin.id,
          snapshotJson: JSON.stringify(snapshot),
        });
        await db.insert(auditLogs).values({
          userId: admin.id,
          module: "settings",
          action: "disable",
          targetType: "setting",
          targetId: String(existing.id),
          summary: `停用配置：${existing.displayName}`,
        });
        return { success: true, version: nextVersion };
      }),
    /**
     * 受控删除仅允许使用当前版本执行。删除会抹除活动记录与全部历史快照中的值和密文；
     * 审计索引只保留操作者、时间和配置标识，避免被删除的密钥或业务参数被重新恢复。
     */
    remove: protectedProcedure
      .input(settingDeleteInput)
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db) throw new Error("数据库连接暂不可用");
        return db.transaction(async tx => {
          const [existing] = await tx
            .select()
            .from(systemSettings)
            .where(eq(systemSettings.id, input.id))
            .limit(1);
          if (!existing)
            throw new TRPCError({
              code: "NOT_FOUND",
              message: "配置项不存在或已删除",
            });
          assertSupportedSettingKey(existing.settingKey);
          assertExpectedSettingVersion(existing.version, input.expectedVersion);
          const deleteResult = await tx
            .delete(systemSettings)
            .where(
              and(
                eq(systemSettings.id, input.id),
                eq(systemSettings.version, input.expectedVersion)
              )
            );
          assertVersionedSettingWrite(deleteResult);
          const histories = await tx
            .select({
              id: configPublishLogs.id,
              snapshotJson: configPublishLogs.snapshotJson,
            })
            .from(configPublishLogs)
            .where(eq(configPublishLogs.settingId, input.id));
          for (const history of histories) {
            await tx
              .update(configPublishLogs)
              .set({
                snapshotJson: redactDeletedConfigSnapshot(history.snapshotJson),
              })
              .where(eq(configPublishLogs.id, history.id));
          }
          await tx.insert(auditLogs).values({
            userId: admin.id,
            module: "settings",
            action: "delete",
            targetType: "setting",
            targetId: existing.settingKey,
            summary: `删除配置：${existing.displayName}；已清除配置值及历史快照中的可恢复内容`,
          });
          return { success: true };
        });
      }),
    /** 验证密钥是否能在服务端安全解密，或验证公开 HTTPS 连接器的基础可达性。 */
    test: protectedProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db) throw new Error("数据库连接暂不可用");
        const setting = await db
          .select()
          .from(systemSettings)
          .where(eq(systemSettings.id, input.id))
          .limit(1);
        if (!setting[0])
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "待测试配置不存在",
          });
        assertSupportedSettingKey(setting[0].settingKey);
        let result: { success: boolean; message: string; statusCode?: number };
        if (setting[0].settingKey.startsWith("WECHAT_OFFICIAL_")) {
          result = await testPublishedOfficialAccountConfiguration();
        } else if (setting[0].isSensitive) {
          decryptSecret(setting[0].secretEncrypted || "");
          result = { success: true, message: "敏感配置加密完整性校验通过" };
        } else if (/(URL|BASE_URL|ENDPOINT)$/.test(setting[0].settingKey)) {
          const url = assertSafeIntegrationUrl(setting[0].valueJson || "");
          try {
            const response = await fetch(url, {
              method: "HEAD",
              redirect: "error",
              signal: AbortSignal.timeout(3500),
            });
            result = {
              success: response.status < 500,
              message:
                response.status < 500
                  ? "外部地址可连通"
                  : "外部地址返回服务端错误",
              statusCode: response.status,
            };
          } catch {
            result = {
              success: false,
              message:
                "未能在 3.5 秒内建立安全连接，请检查地址、网络或服务状态",
            };
          }
        } else {
          result = {
            success: true,
            message: "配置格式校验通过；该类型无需发起远程连接",
          };
        }
        await db.insert(auditLogs).values({
          userId: admin.id,
          module: "settings",
          action: "test",
          targetType: "setting",
          targetId: String(input.id),
          summary: `测试配置：${setting[0].displayName}，${result.message}`,
        });
        if (!result.success) {
          // 不带入地址、密钥或返回报文；操作者可在后台审计中查看受控的失败上下文。
          dispatchInAppSecurityNotification({
            eventCode: "system_connector_test_failed",
            idempotencyKey: `system_connector_test_failed:${input.id}:${Date.now()}`,
            recipientUserId: admin.id,
            title: "系统连接配置测试失败",
            content:
              "系统检测到一项连接配置未通过安全连通性测试，请在系统设置与审计记录中核查。",
            deepLink: "/admin/settings",
          });
          dispatchOfficialAccountSecurityNotification({
            userId: admin.id,
            module: "security",
            eventCode: "system_connector_test_failed",
            targetType: "setting",
            targetId: String(input.id),
            title: "系统连接配置测试失败",
            deepLink: "/admin/settings",
          });
        }
        return result;
      }),
    /** 供新版服务号向导独立检测模板消息插件和私有模板库，不依赖管理员预先填入模板 ID。 */
    checkOfficialAccountTemplateCapability: protectedProcedure.mutation(
      async ({ ctx }) => {
        const admin = await assertSuperAdmin(ctx);
        const result =
          await inspectPublishedOfficialAccountTemplateCapability();
        const db = await getDb();
        if (db)
          await db.insert(auditLogs).values({
            userId: admin.id,
            module: "settings",
            action: "official_account_template_capability_check",
            targetType: "official_account",
            targetId: "template_capability",
            summary: `检测服务号模板消息能力：${result.success ? "通过" : "未通过"}`,
          });
        return result;
      }
    ),
    /** 显示所有已接入业务通知场景的模板字段覆盖，不回传服务号密钥、OpenID 或模板原始敏感配置。 */
    officialAccountTemplateCoverage: protectedProcedure.query(
      async ({ ctx }) => {
        await assertSuperAdmin(ctx);
        return getOfficialAccountNotificationTemplateCoverage();
      }
    ),
    /** 仅读取服务号私有模板库，供超级管理员在本系统中选择合规模板；不返回 AppSecret 或任何用户标识。 */
    listOfficialAccountTemplates: protectedProcedure.mutation(
      async ({ ctx }) => {
        const admin = await assertSuperAdmin(ctx);
        const result = await listPublishedOfficialAccountPrivateTemplates();
        const db = await getDb();
        if (db)
          await db.insert(auditLogs).values({
            userId: admin.id,
            module: "settings",
            action: "official_account_template_list",
            targetType: "official_account",
            targetId: "private_templates",
            summary: `读取服务号私有模板库：${result.success ? `${result.templates.length} 个` : "失败"}`,
          });
        return result;
      }
    ),
    /**
     * 将微信已核验的私有模板写入模板草稿。模板配置采用唯一键，因此在已有配置时会先把旧值
     * 写入可回退历史，再以草稿状态替换当前值；AppID/AppSecret 等服务号凭据不参与本操作。
     */
    createOfficialAccountTemplateDraft: protectedProcedure
      .input(z.object({ templateId: z.string().min(1).max(128) }))
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const discovered = await listPublishedOfficialAccountPrivateTemplates();
        if (!discovered.success)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: discovered.message,
          });
        const selected = discovered.templates.find(
          template => template.templateId === input.templateId
        );
        if (!selected)
          throw new TRPCError({
            code: "NOT_FOUND",
            message:
              "所选模板不在当前服务号私有模板库中，请重新读取模板列表后再选择。",
          });
        if (!isPersistentBusinessTemplateEligible(selected)) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              getPersistentBusinessTemplateEligibilityMessage(selected) ??
              "所选模板不可用于持续业务通知。",
          });
        }
        const db = await getDb();
        if (!db) throw new Error("数据库连接暂不可用");
        const keys = [
          "WECHAT_OFFICIAL_TEMPLATE_ID",
          "WECHAT_OFFICIAL_TEMPLATE_FIELDS",
        ];
        const existing = await db
          .select()
          .from(systemSettings)
          .where(inArray(systemSettings.settingKey, keys));
        const existingByKey = new Map(
          existing.map(setting => [setting.settingKey, setting])
        );
        const fieldMappingJson = JSON.stringify(selected.fieldMapping);
        const nextDrafts = [
          {
            settingKey: "WECHAT_OFFICIAL_TEMPLATE_ID",
            displayName: "公众号业务通知模板 ID",
            valueJson: selected.templateId,
            valuePreview: selected.templateId.slice(0, 256),
            remarks: `由服务号私有模板库自动选择：${selected.title}`.slice(
              0,
              2000
            ),
          },
          {
            settingKey: "WECHAT_OFFICIAL_TEMPLATE_FIELDS",
            displayName: "公众号模板字段映射",
            valueJson: fieldMappingJson,
            valuePreview: fieldMappingJson.slice(0, 256),
            remarks:
              "由服务号模板正文中的 .DATA 字段自动生成；发布前请核对字段含义与合规性。",
          },
        ] as const;
        await db.transaction(async tx => {
          for (const draft of nextDrafts) {
            const current = existingByKey.get(draft.settingKey);
            if (!current) {
              await tx.insert(systemSettings).values({
                category: "公众号消息模板",
                ...draft,
                isSensitive: false,
                status: "draft",
                updatedBy: admin.id,
              });
              continue;
            }
            const nextVersion = current.version + 1;
            const writeResult = await tx
              .update(systemSettings)
              .set({
                category: "公众号消息模板",
                ...draft,
                isSensitive: false,
                status: "draft",
                publishedAt: null,
                version: nextVersion,
                updatedBy: admin.id,
              })
              .where(
                and(
                  eq(systemSettings.id, current.id),
                  eq(systemSettings.version, current.version)
                )
              );
            assertVersionedSettingWrite(writeResult);
            const snapshot = {
              category: current.category,
              settingKey: current.settingKey,
              displayName: current.displayName,
              valueJson: current.valueJson,
              secretEncrypted: current.secretEncrypted,
              valuePreview: current.valuePreview,
              isSensitive: current.isSensitive,
              remarks: current.remarks,
            };
            await tx.insert(configPublishLogs).values({
              settingId: current.id,
              operation: "update",
              version: nextVersion,
              operatorId: admin.id,
              snapshotJson: JSON.stringify(snapshot),
            });
          }
          await tx.insert(auditLogs).values({
            userId: admin.id,
            module: "settings",
            action: "official_account_template_draft",
            targetType: "official_account_template",
            targetId: selected.templateId,
            summary: `从服务号私有模板库生成模板配置草稿：${selected.title}；安全替换 ${existing.length} 项旧模板配置`,
          });
        });
        return {
          success: true,
          replacedExisting: existing.length > 0,
          message: existing.length
            ? "新模板草稿已生成；旧模板值已写入可回退历史。请在配置清单核对后发布模板 ID 与字段映射。草稿期间业务模板通知会暂停，避免新旧模板混用。"
            : "模板 ID 与字段映射草稿已生成。请在配置清单核对后分别发布，业务通知才会启用。",
        };
      }),
    /** 将已核验的私有模板直接绑定到一个业务模块；字段映射由模板 .DATA 字段自动生成并立即发布。 */
    bindOfficialAccountModuleTemplate: protectedProcedure
      .input(
        z.object({
          templateId: z.string().min(1).max(128),
          module: z.enum([
            "purchasing",
            "measurement",
            "finance",
            "machinery",
            "transport",
            "security",
            "labor",
            "construction",
          ]),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const discovered = await listPublishedOfficialAccountPrivateTemplates();
        if (!discovered.success)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: discovered.message,
          });
        const selected = discovered.templates.find(
          template => template.templateId === input.templateId
        );
        if (!selected)
          throw new TRPCError({
            code: "NOT_FOUND",
            message:
              "所选模板不在当前服务号私有模板库中，请重新读取模板列表后再选择。",
          });
        if (!isPersistentBusinessTemplateEligible(selected))
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              getPersistentBusinessTemplateEligibilityMessage(selected) ??
              "所选模板不可用于持续业务通知。",
          });
        const semanticMismatch = getOfficialAccountTemplateSemanticMismatch({
          module: input.module,
          eventCode:
            OFFICIAL_ACCOUNT_NOTIFICATION_TEMPLATE_MATRIX.find(
              item => item.module === input.module
            )?.events[0] ?? input.module,
          templateTitle: selected.title,
        });
        if (semanticMismatch)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              "该模板标题与所选业务模块语义不匹配，不能硬绑定；请在微信模板库选择运输、运单、车辆、装卸土、趟次或结算语义相符的模板。",
          });
        const db = await getDb();
        if (!db) throw new Error("数据库连接暂不可用");
        const settingKey = "WECHAT_OFFICIAL_MODULE_TEMPLATE_MAPPINGS";
        const [existing] = await db
          .select()
          .from(systemSettings)
          .where(eq(systemSettings.settingKey, settingKey))
          .limit(1);
        let mappings: Record<
          string,
          {
            templateId: string;
            title: string;
            templateFields: Record<string, string>;
          }
        > = {};
        if (existing?.valueJson) {
          try {
            const parsed = JSON.parse(existing.valueJson) as unknown;
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed))
              mappings = parsed as typeof mappings;
          } catch {
            /* 损坏配置在本次安全替换时重建 */
          }
        }
        mappings[input.module] = {
          templateId: selected.templateId,
          title: selected.title,
          templateFields: selected.fieldMapping,
        };
        const valueJson = JSON.stringify(mappings);
        await db.transaction(async tx => {
          if (existing) {
            const nextVersion = existing.version + 1;
            const writeResult = await tx
              .update(systemSettings)
              .set({
                category: "公众号消息模板",
                displayName: "公众号业务模块模板绑定",
                valueJson,
                valuePreview: `已绑定 ${Object.keys(mappings).length} 个业务模块`,
                isSensitive: false,
                status: "published",
                publishedAt: new Date(),
                version: nextVersion,
                remarks:
                  "按业务模块自动选择私有模板并生成字段映射，无需手填内部占位符。",
                updatedBy: admin.id,
              })
              .where(
                and(
                  eq(systemSettings.id, existing.id),
                  eq(systemSettings.version, existing.version)
                )
              );
            assertVersionedSettingWrite(writeResult);
            const snapshot = {
              category: existing.category,
              settingKey: existing.settingKey,
              displayName: existing.displayName,
              valueJson: existing.valueJson,
              secretEncrypted: existing.secretEncrypted,
              valuePreview: existing.valuePreview,
              isSensitive: existing.isSensitive,
              remarks: existing.remarks,
            };
            await tx.insert(configPublishLogs).values({
              settingId: existing.id,
              operation: "publish",
              version: nextVersion,
              operatorId: admin.id,
              snapshotJson: JSON.stringify(snapshot),
            });
          } else {
            await tx.insert(systemSettings).values({
              category: "公众号消息模板",
              settingKey,
              displayName: "公众号业务模块模板绑定",
              valueJson,
              valuePreview: `已绑定 1 个业务模块`,
              isSensitive: false,
              status: "published",
              publishedAt: new Date(),
              remarks:
                "按业务模块自动选择私有模板并生成字段映射，无需手填内部占位符。",
              updatedBy: admin.id,
            });
          }
          await tx.insert(auditLogs).values({
            userId: admin.id,
            module: "settings",
            action: "official_account_module_template_bind",
            targetType: "official_account_template",
            targetId: `${input.module}:${selected.templateId}`,
            summary: `绑定服务号模板：${input.module} -> ${selected.title}`,
          });
        });
        return {
          success: true,
          message: `已将“${selected.title}”绑定到${input.module}模块，系统已自动完成字段映射并发布。`,
        };
      }),
    /** 读取已发布的工程水印模板；模板仅控制布局、显示顺序和文案，不接收或保存现场人员输入。 */
    evidenceWatermarkTemplate: protectedProcedure.query(async ({ ctx }) => {
      await assertSuperAdmin(ctx);
      const db = await getDb();
      if (!db)
        return {
          template: normalizeEvidenceWatermarkTemplate(null),
          version: 0,
          status: "default" as const,
        };
      const [setting] = await db
        .select()
        .from(systemSettings)
        .where(eq(systemSettings.settingKey, WATERMARK_TEMPLATE_SETTING_KEY))
        .limit(1);
      let template = normalizeEvidenceWatermarkTemplate(null);
      try {
        template = normalizeEvidenceWatermarkTemplate(
          setting?.valueJson ? JSON.parse(setting.valueJson) : null
        );
      } catch {
        /* 安全降级到默认模板 */
      }
      return {
        template,
        version: setting?.version ?? 0,
        status: setting?.status ?? ("default" as const),
      };
    }),
    /** 超级管理员保存并立即发布工程水印模板，同时生成可回滚的设置历史和操作审计。 */
    saveEvidenceWatermarkTemplate: protectedProcedure
      .input(evidenceWatermarkTemplateInput)
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db) throw new Error("数据库连接暂不可用");
        const valueJson = JSON.stringify(input);
        const [existing] = await db
          .select()
          .from(systemSettings)
          .where(eq(systemSettings.settingKey, WATERMARK_TEMPLATE_SETTING_KEY))
          .limit(1);
        let version = 1;
        await db.transaction(async tx => {
          if (existing) {
            version = existing.version + 1;
            const snapshot = {
              category: existing.category,
              settingKey: existing.settingKey,
              displayName: existing.displayName,
              valueJson: existing.valueJson,
              secretEncrypted: existing.secretEncrypted,
              valuePreview: existing.valuePreview,
              isSensitive: existing.isSensitive,
              remarks: existing.remarks,
            };
            const writeResult = await tx
              .update(systemSettings)
              .set({
                category: "文档影像",
                displayName: "工程水印信息模板",
                valueJson,
                valuePreview: `${input.title} · ${input.fields.length} 项信息`,
                isSensitive: false,
                secretEncrypted: null,
                status: "published",
                version,
                publishedAt: new Date(),
                remarks:
                  "控制工程水印信息卡的字段开关、顺序和展示文案；现场实际信息在采集时生成。",
                updatedBy: admin.id,
              })
              .where(
                and(
                  eq(systemSettings.id, existing.id),
                  eq(systemSettings.version, existing.version)
                )
              );
            assertVersionedSettingWrite(writeResult);
            await tx.insert(configPublishLogs).values({
              settingId: existing.id,
              operation: "publish",
              version,
              operatorId: admin.id,
              snapshotJson: JSON.stringify(snapshot),
            });
          } else {
            await tx.insert(systemSettings).values({
              category: "文档影像",
              settingKey: WATERMARK_TEMPLATE_SETTING_KEY,
              displayName: "工程水印信息模板",
              valueJson,
              valuePreview: `${input.title} · ${input.fields.length} 项信息`,
              isSensitive: false,
              status: "published",
              publishedAt: new Date(),
              remarks:
                "控制工程水印信息卡的字段开关、顺序和展示文案；现场实际信息在采集时生成。",
              updatedBy: admin.id,
            });
          }
          await tx.insert(auditLogs).values({
            userId: admin.id,
            module: "settings",
            action: "save_evidence_watermark_template",
            targetType: "setting",
            targetId: WATERMARK_TEMPLATE_SETTING_KEY,
            summary: `发布工程水印模板：${input.title}，启用 ${input.fields.length} 项信息`,
          });
        });
        return { success: true, version };
      }),
    history: protectedProcedure
      .input(z.object({ settingId: z.number().int().positive() }))
      .query(async ({ ctx, input }) => {
        await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db) return [];
        const logs = await db
          .select({ id: configPublishLogs.id, settingId: configPublishLogs.settingId, operation: configPublishLogs.operation, version: configPublishLogs.version, operatorId: configPublishLogs.operatorId, reviewerId: configPublishLogs.reviewerId, snapshotJson: configPublishLogs.snapshotJson, createdAt: configPublishLogs.createdAt, settingKey: systemSettings.settingKey })
          .from(configPublishLogs)
          .innerJoin(systemSettings, eq(configPublishLogs.settingId, systemSettings.id))
          .where(eq(configPublishLogs.settingId, input.settingId))
          .orderBy(desc(configPublishLogs.createdAt))
          .limit(30);
        // 使用解构彻底移除原始快照字段，避免即使值为 undefined 也被序列化工具或调用方枚举到。
        if (logs.some(log => isSiteOperationsSetting(log.settingKey ?? ""))) throw new TRPCError({ code: "BAD_REQUEST", message: "现场大屏配置历史仅限专用接口" });
        return logs.map(({ snapshotJson, settingKey: _key, ...log }) => ({
          ...log,
          snapshot: sanitizeConfigSnapshot(snapshotJson),
        }));
      }),
    rollback: protectedProcedure
      .input(
        z.object({
          settingId: z.number().int().positive(),
          publishLogId: z.number().int().positive(),
          expectedVersion: z.number().int().positive(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db) throw new Error("数据库连接暂不可用");
        const [setting] = await db
          .select()
          .from(systemSettings)
          .where(eq(systemSettings.id, input.settingId))
          .limit(1);
        const [log] = await db
          .select()
          .from(configPublishLogs)
          .where(
            and(
              eq(configPublishLogs.id, input.publishLogId),
              eq(configPublishLogs.settingId, input.settingId)
            )
          )
          .limit(1);
        if (!setting || !log?.snapshotJson)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "未找到可回滚的配置版本",
          });
        assertSupportedSettingKey(setting.settingKey);
        assertExpectedSettingVersion(setting.version, input.expectedVersion);
        let snapshot: Record<string, unknown>;
        try {
          snapshot = JSON.parse(log.snapshotJson) as Record<string, unknown>;
        } catch {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "历史配置快照已损坏，无法回滚",
          });
        }
        const requiredKeys = [
          "category",
          "settingKey",
          "displayName",
          "isSensitive",
        ];
        if (!requiredKeys.every(key => key in snapshot))
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "历史版本不完整，无法安全回滚",
          });
        const nextVersion = setting.version + 1;
        const writeResult = await db
          .update(systemSettings)
          .set({
            category: String(snapshot.category),
            settingKey: String(snapshot.settingKey),
            displayName: String(snapshot.displayName),
            valueJson:
              typeof snapshot.valueJson === "string"
                ? snapshot.valueJson
                : null,
            secretEncrypted:
              typeof snapshot.secretEncrypted === "string"
                ? snapshot.secretEncrypted
                : null,
            valuePreview:
              typeof snapshot.valuePreview === "string"
                ? snapshot.valuePreview
                : null,
            isSensitive: Boolean(snapshot.isSensitive),
            remarks:
              typeof snapshot.remarks === "string" ? snapshot.remarks : null,
            status: "published",
            version: nextVersion,
            publishedAt: new Date(),
            updatedBy: admin.id,
          })
          .where(
            and(
              eq(systemSettings.id, input.settingId),
              eq(systemSettings.version, input.expectedVersion)
            )
          );
        assertVersionedSettingWrite(writeResult);
        await db.insert(configPublishLogs).values({
          settingId: input.settingId,
          operation: "rollback",
          version: nextVersion,
          operatorId: admin.id,
          snapshotJson: log.snapshotJson,
        });
        await db.insert(auditLogs).values({
          userId: admin.id,
          module: "settings",
          action: "rollback",
          targetType: "setting",
          targetId: String(input.settingId),
          summary: `回滚配置：${setting.displayName} 至历史版本 ${log.version}`,
        });
        return { success: true, version: nextVersion };
      }),
  }),

  acceptance: router({
    /** 仅返回汇总计数和就绪状态，供超级管理员安排真实项目复测，不暴露人员或财务明细。 */
    realDataReadiness: protectedProcedure.query(async ({ ctx }) => {
      await assertSuperAdmin(ctx);
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "SERVICE_UNAVAILABLE",
          message: "数据库连接暂不可用，无法执行真实数据验收预检",
        });
      const [
        [organization],
        [project],
        [roleAssignment],
        [departmentScope],
        [laborWorker],
        [attendance],
        [payroll],
        [dailyReport],
        [evidence],
        [machine],
        [vehicle],
        [diesel],
        [trip],
        [purchaseOrder],
        [inventory],
        [measurementClaim],
        [takeoff],
        [contract],
        [subcontractPackage],
        [financial],
        [officialBinding],
        [officialNotification],
        [officialTemplateGap],
      ] = await Promise.all([
        db.select({ total: count() }).from(organizations),
        db.select({ total: count() }).from(projects),
        db.select({ total: count() }).from(userRoleAssignments),
        db.select({ total: count() }).from(departmentBusinessScopes),
        db.select({ total: count() }).from(laborWorkers),
        db.select({ total: count() }).from(attendanceRecords),
        db.select({ total: count() }).from(payrollStatements),
        db.select({ total: count() }).from(constructionDailyReports),
        db.select({ total: count() }).from(evidenceRecords),
        db.select({ total: count() }).from(machines),
        db.select({ total: count() }).from(transportVehicles),
        db.select({ total: count() }).from(dieselRefuelRecords),
        db.select({ total: count() }).from(transportTrips),
        db.select({ total: count() }).from(purchaseOrders),
        db.select({ total: count() }).from(inventoryTransactions),
        db.select({ total: count() }).from(measurementClaims),
        db.select({ total: count() }).from(measurementTakeoffRecords),
        db.select({ total: count() }).from(outsourceContracts),
        db.select({ total: count() }).from(subcontractPackages),
        db.select({ total: count() }).from(financialRecords),
        db.select({ total: count() }).from(officialAccountBindings),
        db
          .select({ total: count() })
          .from(notificationRecords)
          .where(eq(notificationRecords.channel, "official_account")),
        db
          .select({ total: count() })
          .from(notificationRecords)
          .where(
            and(
              eq(notificationRecords.channel, "official_account"),
              eq(notificationRecords.status, "skipped"),
              eq(notificationRecords.failureCode, "module_template_not_bound")
            )
          ),
      ]);
      return evaluateRealDataReadiness({
        organizations: Number(organization?.total ?? 0),
        projects: Number(project?.total ?? 0),
        roleAssignments: Number(roleAssignment?.total ?? 0),
        departmentScopes: Number(departmentScope?.total ?? 0),
        laborWorkers: Number(laborWorker?.total ?? 0),
        attendanceRecords: Number(attendance?.total ?? 0),
        payrollStatements: Number(payroll?.total ?? 0),
        constructionDailyReports: Number(dailyReport?.total ?? 0),
        evidenceRecords: Number(evidence?.total ?? 0),
        machines: Number(machine?.total ?? 0),
        transportVehicles: Number(vehicle?.total ?? 0),
        dieselRefuelRecords: Number(diesel?.total ?? 0),
        transportTrips: Number(trip?.total ?? 0),
        purchaseOrders: Number(purchaseOrder?.total ?? 0),
        inventoryTransactions: Number(inventory?.total ?? 0),
        measurementClaims: Number(measurementClaim?.total ?? 0),
        measurementTakeoffRecords: Number(takeoff?.total ?? 0),
        outsourceContracts: Number(contract?.total ?? 0),
        subcontractPackages: Number(subcontractPackage?.total ?? 0),
        financialRecords: Number(financial?.total ?? 0),
        officialAccountBindings: Number(officialBinding?.total ?? 0),
        officialAccountNotifications: Number(officialNotification?.total ?? 0),
        officialAccountTemplateGaps: Number(officialTemplateGap?.total ?? 0),
      });
    }),
  }),

  /** 超级管理员总览：统计只提供真实业务记录数量，具体明细继续由各业务模块的服务端权限控制。 */
  business: router({
    statistics: protectedProcedure
      .input(businessStatisticsInput)
      .query(async ({ ctx, input }) => {
        await assertSuperAdmin(ctx);
        return getBusinessModuleStatistics(input ?? {});
      }),
    operatingDashboard: protectedProcedure
      .input(businessStatisticsInput)
      .query(async ({ ctx, input }) => {
        await assertSuperAdmin(ctx);
        const { getOperatingDashboardStatistics } = await import(
          "../services/adminBusinessBackup"
        );
        return getOperatingDashboardStatistics(input ?? {});
      }),
  }),

  /** 业务数据逻辑备份只允许超级管理员发起；不提供在线恢复，避免误覆盖生产数据。 */
  backup: router({
    list: protectedProcedure.query(async ({ ctx }) => {
      await assertSuperAdmin(ctx);
      return listBusinessDataBackups();
    }),
    create: protectedProcedure.mutation(async ({ ctx }) => {
      const admin = await assertSuperAdmin(ctx);
      try {
        const backup = await createBusinessDataBackup(admin.id);
        const db = await getDb();
        if (db)
          await db.insert(auditLogs).values({
            userId: admin.id,
            module: "backup",
            action: "create",
            targetType: "business_data_backup",
            targetId: String(backup.id),
            summary: `创建业务数据逻辑备份：${backup.fileName}（${backup.recordCount} 条）`,
          });
        return backup;
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "创建业务数据备份失败";
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message });
      }
    }),
    download: protectedProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(async ({ ctx, input }) => {
        const admin = await assertSuperAdmin(ctx);
        try {
          const backup = await getBusinessDataBackupDownload(input.id);
          const db = await getDb();
          if (db)
            await db.insert(auditLogs).values({
              userId: admin.id,
              module: "backup",
              action: "download",
              targetType: "business_data_backup",
              targetId: String(input.id),
              summary: `下载业务数据逻辑备份：${backup.fileName}`,
            });
          return backup;
        } catch (error) {
          const message =
            error instanceof Error ? error.message : "读取业务数据备份失败";
          throw new TRPCError({ code: "NOT_FOUND", message });
        }
      }),
    fullStatus: protectedProcedure.query(async ({ ctx }) => {
      await assertSuperAdmin(ctx);
      return getSelfHostDatabaseBackupStatus();
    }),
    fullHistory: protectedProcedure.query(async ({ ctx }) => {
      await assertSuperAdmin(ctx);
      const db = await getDb();
      if (!db) return [];
      const rows = await db
        .select({
          id: auditLogs.id,
          createdAt: auditLogs.createdAt,
          action: auditLogs.action,
          operatorName: users.name,
        })
        .from(auditLogs)
        .leftJoin(users, eq(auditLogs.userId, users.id))
        .where(
          and(
            eq(auditLogs.module, "backup"),
            eq(auditLogs.targetType, "full_database_backup"),
            inArray(auditLogs.action, [
              "create_requested",
              "create",
              "create_failed",
            ])
          )
        )
        .orderBy(desc(auditLogs.id))
        .limit(20);
      return rows.map(row => ({
        id: row.id,
        createdAt: row.createdAt,
        operatorName: row.operatorName || "超级管理员",
        status:
          row.action === "create"
            ? "success"
            : row.action === "create_failed"
              ? "failed"
              : "requested",
        description:
          row.action === "create"
            ? "已生成并逐表校验新的完整备份"
            : row.action === "create_failed"
              ? "启动或结果校验未完成；上次成功备份仍保留，请结合时间查看受控服务日志"
              : "已提交完整备份请求，结果以完成记录和新的可用备份为准",
      }));
    }),
    createFull: protectedProcedure.mutation(async ({ ctx }) => {
      const admin = await assertSuperAdmin(ctx);
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "暂时无法记录备份操作，请稍后重试",
        });
      await db.insert(auditLogs).values({
        userId: admin.id,
        module: "backup",
        action: "create_requested",
        targetType: "full_database_backup",
        targetId: null,
        summary: "超级管理员提交完整数据库备份请求；尚未宣布完成",
      });
      try {
        const backup = await createSelfHostDatabaseBackup();
        await db.insert(auditLogs).values({
          userId: admin.id,
          module: "backup",
          action: "create",
          targetType: "full_database_backup",
          targetId: backup.sha256.slice(0, 16),
          summary: `创建完整数据库备份：${backup.tableCount} 张表，gzip 校验与逐表定义校验通过`,
        });
        return backup;
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "完整数据库备份失败";
        await db.insert(auditLogs).values({
          userId: admin.id,
          module: "backup",
          action: "create_failed",
          targetType: "full_database_backup",
          targetId: null,
          summary:
            "完整备份请求启动或结果校验未完成；请结合操作时间核对应用服务和备份服务日志",
        });
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message });
      }
    }),
  }),

  audit: router({
    list: protectedProcedure.query(async ({ ctx }) => {
      await assertSuperAdmin(ctx);
      const db = await getDb();
      if (!db) return [];
      return db
        .select()
        .from(auditLogs)
        .orderBy(desc(auditLogs.createdAt))
        .limit(200);
    }),
    integrity: protectedProcedure.query(async ({ ctx }) => {
      await assertSuperAdmin(ctx);
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "数据库连接暂不可用，无法校验审计链",
        });
      const sealResult = await sealUnchainedAuditLogs(db);
      return {
        ...(await verifyAuditIntegrityChain(db)),
        ...sealResult,
        completeSeal: !sealResult.mayHaveMore,
      };
    }),
    sensitiveAccesses: protectedProcedure
      .input(
        z.object({
          projectId: z.number().int().positive().optional(),
          limit: z.number().int().min(1).max(300).default(100),
        })
      )
      .query(async ({ ctx, input }) => {
        await assertSuperAdmin(ctx);
        const db = await getDb();
        if (!db) return [];
        const rows = await db
          .select()
          .from(sensitiveDataAccessLogs)
          .orderBy(desc(sensitiveDataAccessLogs.createdAt))
          .limit(input.limit);
        return input.projectId
          ? rows.filter(row => row.projectId === input.projectId)
          : rows;
      }),
  }),
});

const notifyOfficialAccountBusinessEventSafely = afterBusinessDocumentCommit(notifyOfficialAccountBusinessEventSafelyImmediate);

const notifyAliyunSmsSafely = afterBusinessDocumentCommit(notifyAliyunSmsSafelyImmediate);
