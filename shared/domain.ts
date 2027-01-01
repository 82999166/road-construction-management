/**
 * 施工承包业务的共享领域常量与纯计算函数。
 * 本文件不得依赖数据库、HTTP 或前端运行环境，便于在服务端、前端和测试中复用。
 */

/** 日常采购必须保持的 12 类固定分类。 */
export const PURCHASE_CATEGORY_CATALOG = [
  { code: "OFFICE", name: "办公用品", sortOrder: 10 },
  { code: "CANTEEN", name: "食堂食材与用品", sortOrder: 20 },
  { code: "LABOR_PROTECTION", name: "劳保与防暑物资", sortOrder: 30 },
  { code: "FUEL", name: "油料与润滑油", sortOrder: 40 },
  { code: "SPARE_PARTS", name: "机械零配件", sortOrder: 50 },
  { code: "TOOLS", name: "工器具与低值易耗品", sortOrder: 60 },
  { code: "WATER_ELECTRICITY", name: "水电气与网络", sortOrder: 70 },
  { code: "DORMITORY", name: "宿舍与营地用品", sortOrder: 80 },
  { code: "VEHICLE", name: "车辆零配件、保养与通勤费用", sortOrder: 90 },
  { code: "MAINTENANCE", name: "维修与临建维护", sortOrder: 100 },
  { code: "SAFETY", name: "安全文明施工物资", sortOrder: 110 },
  { code: "OTHER", name: "其他经审批零星采购", sortOrder: 120 },
] as const;

/**
 * 领域异常编码用于让接口层稳定识别业务失败原因，避免以英文运行时错误直接暴露给移动端。
 * 所有资金、审批、业务单据计算的校验失败均应优先使用该异常类型。
 */
export type DomainErrorCode = "INVALID_PARAMETER" | "INVALID_STATUS_TRANSITION" | "INSUFFICIENT_PERMISSION" | "CONFIGURATION_MISSING";

export class ConstructionDomainError extends Error {
  constructor(
    public readonly code: DomainErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ConstructionDomainError";
  }
}

/**
 * 所有可审批业务单据复用的基础状态机。
 * 采购、计量、工资、机械结算、运输趟次可在此基础上增加专业状态，禁止绕过审核直接结算。
 */
export const APPROVAL_STATUS_TRANSITIONS = {
  draft: ["submitted", "void"],
  submitted: ["reviewing", "rejected", "void"],
  reviewing: ["approved", "rejected", "void"],
  approved: ["settled", "void"],
  rejected: ["draft", "void"],
  settled: [],
  void: [],
} as const;

/**
 * 服务端通知、审计摘要与打印数据统一使用中文业务状态。
 * 事件编码、数据库枚举和 API 参数仍保持稳定的英文值，避免文案调整影响状态机。
 * 未登记状态不回显内部枚举，统一提示人工核对。
 */
export const BUSINESS_STATUS_LABELS: Record<string, string> = {
  draft: "草稿",
  pending: "待办理",
  pending_review: "待复核",
  submitted: "已提交",
  allocated: "已分配",
  reviewing: "审核中",
  reviewed: "已复核",
  approved: "已审核",
  verified: "已核验",
  rejected: "已退回",
  received: "已收货",
  stocked: "已入库",
  ordered: "已下单",
  confirmed: "已确认",
  generated: "已生成",
  handed_off: "已交接",
  ready_for_handoff: "待交接",
  receipt_recorded: "已登记回执",
  not_applicable: "不适用",
  issued: "已开具",
  red_flushed: "已红冲",
  closed: "已关闭",
  settled: "已结算",
  paid: "已付款",
  partial: "部分付款",
  unpaid: "待付款",
  void: "已作废",
  locked: "已锁定",
  active: "启用",
  suspended: "已暂停",
  expired: "已到期",
  disabled: "已停用",
  publishing: "发送中",
  published: "已发布",
  cancelled: "已取消",
  sent: "已发送",
  failed: "发送失败",
};

/** 获取用户可见的中文状态，禁止将新增或异常内部枚举直接显示给业务人员。 */
export function getBusinessStatusLabel(status: string): string {
  return BUSINESS_STATUS_LABELS[status] ?? "状态待核对";
}

/** 考勤来源只在表格、导出和打印中转换为中文；接口参数与数据库枚举保持稳定。 */
export const ATTENDANCE_SOURCE_LABELS: Record<string, string> = {
  manual: "手工登记",
  mobile: "移动端登记",
  device: "考勤设备",
  import: "导入记录",
};

/** 未登记的来源不得将内部枚举直接回显给业务人员。 */
export function getAttendanceSourceLabel(source: unknown): string {
  if (typeof source !== "string" || !source.trim()) return "来源待核对";
  return ATTENDANCE_SOURCE_LABELS[source.trim().toLowerCase()] ?? "来源待核对";
}

/** 发票类型只在用户界面、导出和打印中映射为中文；财税接口枚举保持稳定。 */
export const INVOICE_TYPE_LABELS: Record<string, string> = {
  vat_special: "增值税专票",
  vat_normal: "增值税普票",
  electronic: "电子发票",
  receipt: "收据",
  other: "其他票据",
};

/** 未登记的票据枚举不得直接显示给业务人员。 */
export function getInvoiceTypeLabel(invoiceType: unknown): string {
  if (typeof invoiceType !== "string" || !invoiceType.trim()) return "票据类型待核对";
  return INVOICE_TYPE_LABELS[invoiceType.trim().toLowerCase()] ?? "票据类型待核对";
}

/** 读卡校验状态与普通单据状态分离，禁止把 accepted 等内部枚举直接展示给现场人员。 */
export const CARD_VALIDATION_STATUS_LABELS: Record<string, string> = {
  accepted: "校验通过",
  duplicate: "重复刷卡已识别",
  needs_review: "待人工核验",
  rejected: "校验未通过",
  "校验通过": "校验通过",
  "重复刷卡已识别": "重复刷卡已识别",
  "待人工核验": "待人工核验",
  "校验未通过": "校验未通过",
};

/** 读卡详情可兼容服务端已中文化投影；未知或空状态统一安全回退。 */
export function getCardValidationStatusLabel(status: unknown): string {
  if (typeof status !== "string" || !status.trim()) return "状态待核对";
  return CARD_VALIDATION_STATUS_LABELS[status.trim().toLowerCase()] ?? "状态待核对";
}

/**
 * 核验原因仅展示可读中文业务说明。出现英文、协议字段或上游内部错误时，
 * 统一收口为人工核对提示，避免客户端绕过服务端投影而泄露内部编码。
 */
export function getSafeCardValidationReason(reason: unknown): string | null {
  if (typeof reason !== "string" || !reason.trim()) return null;
  const value = reason.trim();
  return /[A-Za-z]/.test(value) ? "请由管理员核对车辆卡、地点与时间。" : value;
}

/** 施工日报从现场草稿到归档的受控状态机；已锁定日报不得回退或修改。 */
export const CONSTRUCTION_DAILY_REPORT_STATUS_TRANSITIONS = {
  draft: ["submitted"],
  submitted: ["approved", "rejected"],
  approved: ["locked"],
  rejected: ["draft"],
  locked: [],
} as const;

/** 校验施工日报的提交、审核、退回及锁定状态，避免绕过现场记录的追溯边界。 */
export function assertConstructionDailyReportStatusTransition(from: keyof typeof CONSTRUCTION_DAILY_REPORT_STATUS_TRANSITIONS, to: string): void {
  if (!CONSTRUCTION_DAILY_REPORT_STATUS_TRANSITIONS[from].includes(to as never)) {
    throw new ConstructionDomainError("INVALID_STATUS_TRANSITION", `施工日报不允许从“${from}”流转至“${to}”`);
  }
}

/** 校验单据状态是否允许流转，供审批、资金和业务单据计算的校验失败均应优先使用该异常类型。 */
export function assertApprovalTransition(from: keyof typeof APPROVAL_STATUS_TRANSITIONS, to: string): void {
  if (!APPROVAL_STATUS_TRANSITIONS[from].includes(to as never)) {
    throw new ConstructionDomainError("INVALID_STATUS_TRANSITION", `单据状态不允许从“${from}”流转至“${to}”`);
  }
}

/** 采购申请从申请到库存归集的专用状态机，关闭后的单据只读，禁止回退重算。 */
export const PURCHASE_REQUEST_STATUS_TRANSITIONS = {
  draft: ["submitted"],
  submitted: ["approved", "rejected"],
  approved: ["ordered"],
  ordered: ["received"],
  received: ["stocked"],
  stocked: ["closed"],
  closed: [],
  rejected: ["draft"],
} as const;

/** 校验采购申请的状态变更，确保采购、收货、入库和关闭顺序可追溯。 */
export function assertPurchaseRequestStatusTransition(from: keyof typeof PURCHASE_REQUEST_STATUS_TRANSITIONS, to: string): void {
  if (!PURCHASE_REQUEST_STATUS_TRANSITIONS[from].includes(to as never)) {
    throw new ConstructionDomainError("INVALID_STATUS_TRANSITION", `采购申请状态不允许从“${from}”流转至“${to}”`);
  }
}

/** 采购订单独立于申请流转，收货和关闭均不能由已关闭订单回退。 */
export const PURCHASE_ORDER_STATUS_TRANSITIONS = {
  draft: ["confirmed", "void"],
  confirmed: ["received", "void"],
  received: ["closed"],
  closed: [],
  void: [],
} as const;

/** 校验采购订单的确认、收货和关闭状态，避免修改已归档订单。 */
export function assertPurchaseOrderStatusTransition(from: keyof typeof PURCHASE_ORDER_STATUS_TRANSITIONS, to: string): void {
  if (!PURCHASE_ORDER_STATUS_TRANSITIONS[from].includes(to as never)) {
    throw new ConstructionDomainError("INVALID_STATUS_TRANSITION", `采购订单状态不允许从“${from}”流转至“${to}”`);
  }
}

/** 工资条状态机与通用单据不同：会计退回后回到草稿，支付和作废后不可再次编辑。 */
export const PAYROLL_STATUS_TRANSITIONS = {
  draft: ["reviewing", "void"],
  reviewing: ["approved", "draft", "void"],
  approved: ["partial", "paid", "void"],
  /** 已实际发放任意款项后，只能由付款明细继续补足，不能回退或作废。 */
  partial: ["paid"],
  paid: [],
  void: [],
} as const;

/** 校验工资条提交、会计审核、支付和作废是否属于允许的业务状态流转。 */
export function assertPayrollStatusTransition(from: keyof typeof PAYROLL_STATUS_TRANSITIONS, to: string): void {
  if (!PAYROLL_STATUS_TRANSITIONS[from].includes(to as never)) {
    throw new ConstructionDomainError("INVALID_STATUS_TRANSITION", `工资条状态不允许从“${from}”流转至“${to}”`);
  }
}

/** 机械成本从录入、审核到结算的专用状态机，结算完成后只读以确保成本可追溯。 */
export const MACHINE_COST_STATUS_TRANSITIONS = {
  draft: ["approved", "void"],
  approved: ["settled", "void"],
  settled: [],
  void: [],
} as const;

/** 校验机械成本记录的审核与结算状态流转。 */
export function assertMachineCostStatusTransition(from: keyof typeof MACHINE_COST_STATUS_TRANSITIONS, to: string): void {
  if (!MACHINE_COST_STATUS_TRANSITIONS[from].includes(to as never)) {
    throw new ConstructionDomainError("INVALID_STATUS_TRANSITION", `机械成本状态不允许从“${from}”流转至“${to}”`);
  }
}

/** 运输趟次从草稿、提交、核验到结算的专用状态机，禁止已结算趟次重算或回退。 */
export const TRANSPORT_TRIP_STATUS_TRANSITIONS = {
  draft: ["submitted", "void"],
  submitted: ["verified", "void"],
  verified: ["settled", "void"],
  settled: [],
  void: [],
} as const;

/** 校验运输趟次的提交、核验、结算或作废状态流转。 */
export function assertTransportTripStatusTransition(from: keyof typeof TRANSPORT_TRIP_STATUS_TRANSITIONS, to: string): void {
  if (!TRANSPORT_TRIP_STATUS_TRANSITIONS[from].includes(to as never)) {
    throw new ConstructionDomainError("INVALID_STATUS_TRANSITION", `运输趟次状态不允许从“${from}”流转至“${to}”`);
  }
}

/** 校验现场影像的二进制文件头，阻止只伪造 MIME 类型的非图片文件进入对象存储。 */
export function assertEvidenceImageSignature(bytes: Uint8Array, mimeType: "image/jpeg" | "image/png"): void {
  const isJpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isPng = bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
  if ((mimeType === "image/jpeg" && !isJpeg) || (mimeType === "image/png" && !isPng)) {
    throw new ConstructionDomainError("INVALID_PARAMETER", "影像内容与声明格式不一致");
  }
}

/** 业务移动端菜单目录，由服务端根据岗位/角色进行动态过滤。 */
export const MOBILE_MENU_CATALOG = [
  { code: "WORKBENCH", title: "工作台", icon: "LayoutDashboard", roles: ["ALL"] },
  { code: "TOOL_KNOWLEDGE", title: "工具知识", icon: "Calculator", roles: ["ALL"] },
  { code: "CONSTRUCTION", title: "施工现场", icon: "HardHat", roles: ["PROJECT_MANAGER", "CONSTRUCTION_MANAGER", "SAFETY_MANAGER"] },
  { code: "LABOR", title: "劳务工资", icon: "ContactRound", roles: ["LABOR_MANAGER", "ACCOUNTANT", "FINANCE_MANAGER", "PROJECT_MANAGER"] },
  { code: "MACHINERY", title: "机械管理", icon: "Tractor", roles: ["MACHINERY_MANAGER", "PROJECT_MANAGER", "FINANCE_MANAGER"] },
  { code: "TRANSPORT", title: "运输管理", icon: "Truck", roles: ["TRANSPORT_MANAGER", "DRIVER", "PROJECT_MANAGER", "FINANCE_MANAGER"] },
  { code: "PURCHASING", title: "采购仓储", icon: "PackageSearch", roles: ["PURCHASER", "WAREHOUSE_MANAGER", "LOGISTICS_MANAGER", "FINANCE_MANAGER"] },
  { code: "MEASUREMENT", title: "计量结算", icon: "Ruler", roles: ["MEASUREMENT_MANAGER", "FINANCE_MANAGER", "PROJECT_MANAGER"] },
  { code: "CONTRACT", title: "外包合同", icon: "FileText", roles: ["PROJECT_MANAGER", "CONSTRUCTION_MANAGER", "TRANSPORT_MANAGER", "FINANCE_MANAGER", "ACCOUNTANT"] },
  { code: "FINANCE", title: "财务成本", icon: "WalletCards", roles: ["FINANCE_MANAGER", "ACCOUNTANT", "CASHIER", "PROJECT_MANAGER", "AUDIT_VIEWER"] },
  { code: "DIESEL", title: "柴油管理", icon: "Fuel", roles: ["FINANCE_MANAGER", "ACCOUNTANT", "MACHINERY_MANAGER", "TRANSPORT_MANAGER", "PROJECT_MANAGER"] },
  { code: "EVIDENCE", title: "水印取证", icon: "Camera", roles: ["ALL"] },
  { code: "MESSAGES", title: "消息中心", icon: "Bell", roles: ["ALL"] },
] as const;

/** 将金额统一保留至两位小数，避免浮点展示误差。 */
function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * 计算渣土车货厢理论方量。
 * @param lengthMeters 货厢内部长度（米）
 * @param widthMeters 货厢内部宽度（米）
 * @param heightMeters 货厢内部高度（米）
 * @param loadFactor 装载系数，范围为 0~1，用于扣除不能满载或堆尖等实际因素
 */
export function calculateTheoreticalVolume(
  lengthMeters: number,
  widthMeters: number,
  heightMeters: number,
  loadFactor = 1,
): number {
  if (lengthMeters <= 0 || widthMeters <= 0 || heightMeters <= 0) {
    throw new ConstructionDomainError("INVALID_PARAMETER", "货厢长、宽、高必须大于 0");
  }
  if (loadFactor <= 0 || loadFactor > 1.5) {
    throw new ConstructionDomainError("INVALID_PARAMETER", "装载系数必须大于 0 且不超过 1.5");
  }
  return Math.round(lengthMeters * widthMeters * heightMeters * loadFactor * 1000) / 1000;
}

/** 运输阶梯运价默认递增步长：0.5 公里（即每增加 0.5 公里递增一档）。 */
export const DEFAULT_FREIGHT_STEP_DISTANCE_KM = 0.5;

/** 将数据库存储的步长（整数米）转换为统一的公里（保留至多 3 位小数）。 */
export function freightStepMetersToKm(stepMeters: number | string | null | undefined): number {
  const numeric = Number(stepMeters);
  if (!Number.isFinite(numeric) || numeric <= 0) return DEFAULT_FREIGHT_STEP_DISTANCE_KM;
  return Math.round(numeric) / 1000;
}

/** 将业务端填写的递增步长（公里）精确换算为数据库整数米（精度 0.001 公里 = 1 米）。 */
export function freightStepKmToMeters(stepDistanceKm: number | string): number {
  const numeric = Number(stepDistanceKm);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    throw new ConstructionDomainError("INVALID_PARAMETER", "递增里程步长必须大于 0 公里");
  }
  const meters = Math.round((numeric + Number.EPSILON) * 1000);
  if (meters < 1) {
    throw new ConstructionDomainError("INVALID_PARAMETER", "递增里程步长最小为 0.001 公里");
  }
  return meters;
}

/**
 * 按“起步里程（公里）+ 每增加固定公里步长（默认 0.5 公里）递增单价”规则计算单趟运费。
 * 统一以 0.001 公里（整数米）刻度消除 IEEE 754 浮点数相减误差（如 1.7 - 0.2 = 1.5000000000000002 公里误多算一档），
 * 增距档次按向上取整处理，超出起步里程即进入对应递增档次。
 */
export function calculateTieredFreightAmount(params: {
  actualDistanceKm: number;
  startDistanceKm: number;
  basePricePerUnit: number;
  stepDistanceKm?: number;
  stepMeters?: number;
  stepIncreasePerUnit: number;
  settlementQuantity: number;
}): { billableSteps: number; unitPrice: number; totalAmount: number } {
  const {
    actualDistanceKm,
    startDistanceKm,
    basePricePerUnit,
    stepDistanceKm,
    stepMeters,
    stepIncreasePerUnit,
    settlementQuantity,
  } = params;

  if (
    actualDistanceKm < 0 ||
    startDistanceKm < 0 ||
    basePricePerUnit < 0 ||
    stepIncreasePerUnit < 0 ||
    settlementQuantity < 0
  ) {
    throw new ConstructionDomainError("INVALID_PARAMETER", "运价计算参数不能为负数");
  }

  let resolvedStepMeters: number;
  if (stepDistanceKm !== undefined) {
    resolvedStepMeters = freightStepKmToMeters(stepDistanceKm);
  } else {
    if (stepMeters === undefined || !Number.isFinite(stepMeters) || stepMeters <= 0) {
      throw new ConstructionDomainError("INVALID_PARAMETER", "递增里程单位必须大于 0 米");
    }
    resolvedStepMeters = Math.round(stepMeters);
  }

  const actualMeters = Math.round((actualDistanceKm + Number.EPSILON) * 1000);
  const startMeters = Math.round((startDistanceKm + Number.EPSILON) * 1000);
  const excessMeters = Math.max(0, actualMeters - startMeters);
  const billableSteps = excessMeters === 0 ? 0 : Math.ceil(excessMeters / resolvedStepMeters);
  const unitPrice = roundMoney(basePricePerUnit + billableSteps * stepIncreasePerUnit);
  return {
    billableSteps,
    unitPrice,
    totalAmount: roundMoney(unitPrice * settlementQuantity),
  };
}

/**
 * 计算装土点至卸土点指定公里运距下的单方/单位运价构成明细，供路线配置与运价弹窗实时核对。
 */
export function describeTieredFreightPricing(params: {
  distanceKm: number;
  startDistanceKm: number;
  basePricePerUnit: number;
  stepDistanceKm?: number;
  stepMeters?: number;
  stepIncreasePerUnit: number;
}): {
  distanceKm: number;
  startDistanceKm: number;
  stepDistanceKm: number;
  excessDistanceKm: number;
  billableSteps: number;
  extraPricePerUnit: number;
  unitPrice: number;
} {
  const resolvedStepMeters =
    params.stepDistanceKm !== undefined
      ? freightStepKmToMeters(params.stepDistanceKm)
      : Math.max(1, Math.round(Number(params.stepMeters) || 500));
  const actualMeters = Math.max(0, Math.round((params.distanceKm + Number.EPSILON) * 1000));
  const startMeters = Math.max(0, Math.round((params.startDistanceKm + Number.EPSILON) * 1000));
  const excessMeters = Math.max(0, actualMeters - startMeters);
  const tier = calculateTieredFreightAmount({
    actualDistanceKm: actualMeters / 1000,
    startDistanceKm: startMeters / 1000,
    basePricePerUnit: params.basePricePerUnit,
    stepMeters: resolvedStepMeters,
    stepIncreasePerUnit: params.stepIncreasePerUnit,
    settlementQuantity: 1,
  });
  return {
    distanceKm: actualMeters / 1000,
    startDistanceKm: startMeters / 1000,
    stepDistanceKm: resolvedStepMeters / 1000,
    excessDistanceKm: excessMeters / 1000,
    billableSteps: tier.billableSteps,
    extraPricePerUnit: roundMoney(tier.billableSteps * params.stepIncreasePerUnit),
    unitPrice: tier.unitPrice,
  };
}

/**
 * 汇总外租机械结算金额。不同合同可按月/日/小时/台班任一方式计租，
 * 油料、加班、维修、进退场等费用均独立入账，避免混入租金而无法追溯。
 */
export function calculateMachineSettlement(params: {
  leaseAmount: number;
  dieselLiters: number;
  dieselUnitPrice: number;
  overtimeHours: number;
  overtimeHourlyRate: number;
  repairAmount: number;
  mobilizationAmount: number;
  deductionAmount: number;
  /** 其他经批准的机械成本，例如临时场地、辅材或非例行服务费。 */
  otherAmount?: number;
}): { fuelAmount: number; overtimeAmount: number; totalAmount: number } {
  const values = Object.values(params);
  if (values.some(value => value < 0 || !Number.isFinite(value))) {
    throw new ConstructionDomainError("INVALID_PARAMETER", "机械结算参数必须为有效的非负数");
  }

  const fuelAmount = roundMoney(params.dieselLiters * params.dieselUnitPrice);
  const overtimeAmount = roundMoney(params.overtimeHours * params.overtimeHourlyRate);
  const totalAmount = roundMoney(
    params.leaseAmount + fuelAmount + overtimeAmount + params.repairAmount + params.mobilizationAmount + (params.otherAmount ?? 0) - params.deductionAmount,
  );
  return { fuelAmount, overtimeAmount, totalAmount };
}

/**
 * 计算工资条的应发、扣款与实发金额。
 * 实发金额只能由服务端按统一规则生成，前端不得直接提交或覆盖，避免工资条金额被绕过核算逻辑篡改。
 */
export function calculatePayrollAmounts(params: { payableAmount: number; deductionAmount: number }): {
  payableAmount: number;
  deductionAmount: number;
  actualAmount: number;
} {
  const { payableAmount, deductionAmount } = params;
  if (![payableAmount, deductionAmount].every(value => Number.isFinite(value) && value >= 0)) {
    throw new ConstructionDomainError("INVALID_PARAMETER", "工资应发金额与扣款金额必须为有效的非负数");
  }
  if (deductionAmount > payableAmount) {
    throw new ConstructionDomainError("INVALID_PARAMETER", "工资扣款金额不得大于应发金额");
  }
  return {
    payableAmount: roundMoney(payableAmount),
    deductionAmount: roundMoney(deductionAmount),
    actualAmount: roundMoney(payableAmount - deductionAmount),
  };
}

/**
 * 员工工资应计预览。
 *
 * 此函数只根据已确认/锁定的考勤生成“待审核草稿”的应发预览，绝不代表实际付款。
 * 月薪暂采用项目既有会计模板相同的 30 天折算口径；计件制没有经过验收的数量来源，
 * 必须阻断自动制单，由劳资人员先维护计件结算依据。
 */
export function calculateEmployeePayrollAccrual(params: {
  salaryBasis: "monthly" | "daily" | "hourly" | "piecework" | null;
  baseSalary: number | null;
  confirmedAttendanceDays: number;
  normalHours: number;
  overtimeHours: number;
}): {
  calculable: boolean;
  payableAmount: number | null;
  calculationLabel: string;
  blockedReason: string | null;
} {
  const { salaryBasis, baseSalary, confirmedAttendanceDays, normalHours, overtimeHours } = params;
  if (!salaryBasis) {
    return { calculable: false, payableAmount: null, calculationLabel: "—", blockedReason: "未维护计薪口径" };
  }
  if (baseSalary === null || !Number.isFinite(baseSalary) || baseSalary < 0) {
    return { calculable: false, payableAmount: null, calculationLabel: "—", blockedReason: "未维护有效基础薪资/单价" };
  }
  if (![confirmedAttendanceDays, normalHours, overtimeHours].every(value => Number.isFinite(value) && value >= 0)) {
    throw new ConstructionDomainError("INVALID_PARAMETER", "考勤天数和工时必须为有效的非负数");
  }
  if (salaryBasis === "piecework") {
    return { calculable: false, payableAmount: null, calculationLabel: "计件需验收数量", blockedReason: "计件工资尚未关联经审核的工程量/验收数量，不能自动生成工资条" };
  }
  if (salaryBasis === "monthly") {
    return {
      calculable: true,
      payableAmount: roundMoney((baseSalary / 30) * confirmedAttendanceDays),
      calculationLabel: `月薪 ¥${roundMoney(baseSalary)} ÷ 30 天 × ${confirmedAttendanceDays} 天已确认考勤`,
      blockedReason: null,
    };
  }
  if (salaryBasis === "daily") {
    return {
      calculable: true,
      payableAmount: roundMoney(baseSalary * confirmedAttendanceDays),
      calculationLabel: `日薪 ¥${roundMoney(baseSalary)} × ${confirmedAttendanceDays} 天已确认考勤`,
      blockedReason: null,
    };
  }
  const billableHours = normalHours + overtimeHours;
  return {
    calculable: true,
    payableAmount: roundMoney(baseSalary * billableHours),
    calculationLabel: `时薪 ¥${roundMoney(baseSalary)} × ${roundMoney(billableHours)} 小时已确认工时（含 ${roundMoney(overtimeHours)} 小时加班）`,
    blockedReason: null,
  };
}

/**
 * 工资审核属于会计职责。ALL 仅代表经过系统级管理员认证的应急管理身份，
 * 不能被普通财务负责人或劳资管理员角色替代。
 */
export function canApprovePayroll(roleCodes: readonly string[]) {
  return roleCodes.includes("ALL") || roleCodes.includes("ACCOUNTANT");
}

/**
 * 工资发放确认属于资金执行动作，只允许财务负责人或系统级应急管理身份操作。
 * 会计审核和实际发放拆分，避免单一岗位同时完成审核与支付确认。
 */
export function canPayPayroll(roleCodes: readonly string[]) {
  return roleCodes.includes("ALL") || roleCodes.includes("FINANCE_MANAGER");
}

/**
 * 工资条作废仅能发生在发放确认前，由会计或财务负责人办理并留下原因审计。
 * 已支付工资条不在此权限判断中放行，最终状态机仍会拒绝任何回退。
 */
export function canVoidPayroll(roleCodes: readonly string[]) {
  return roleCodes.includes("ALL") || roleCodes.includes("ACCOUNTANT") || roleCodes.includes("FINANCE_MANAGER");
}

/**
 * 校验单日考勤工时。正常工时和加班工时分别保留，是为了工资核算能区分班次与加班；
 * 但二者合计不能超过自然日 24 小时。
 */
export function assertAttendanceWorkHours(workHours: number, overtimeHours: number) {
  if (![workHours, overtimeHours].every(value => Number.isFinite(value) && value >= 0 && value <= 24)) {
    throw new ConstructionDomainError("INVALID_PARAMETER", "正常工时和加班工时必须为 0 至 24 之间的有效数值");
  }
  if (workHours + overtimeHours > 24) {
    throw new ConstructionDomainError("INVALID_PARAMETER", "正常工时与加班工时合计不得超过 24 小时");
  }
}

/**
 * 汇总工资条金额和审批状态。数据库 decimal 字段在运行时可能是字符串，
 * 因此在业务层统一转换并四舍五入，确保移动端统计、打印报表与后续导出使用同一口径。
 */
export function summarizePayrollStatements(items: ReadonlyArray<{
  payableAmount: string | number;
  deductionAmount: string | number;
  actualAmount: string | number;
  status: string;
}>) {
  return {
    payableAmount: roundMoney(items.reduce((sum, item) => sum + Number(item.payableAmount), 0)),
    deductionAmount: roundMoney(items.reduce((sum, item) => sum + Number(item.deductionAmount), 0)),
    actualAmount: roundMoney(items.reduce((sum, item) => sum + Number(item.actualAmount), 0)),
    awaitingReviewCount: items.filter(item => item.status === "reviewing").length,
    awaitingReviewAmount: roundMoney(items.filter(item => item.status === "reviewing").reduce((sum, item) => sum + Number(item.actualAmount), 0)),
    approvedCount: items.filter(item => item.status === "approved").length,
  };
}

/**
 * 校验实名制证照的文件头与声明 MIME 类型一致。
 * 浏览器传入的 MIME 值并不可信，因此服务端还需检查 JPEG、PNG 与 PDF 的固定签名。
 */
export function assertCertificateFileSignature(bytes: Uint8Array, mimeType: "image/jpeg" | "image/png" | "application/pdf") {
  const hasPrefix = (...prefix: number[]) => prefix.every((value, index) => bytes[index] === value);
  const valid = mimeType === "image/jpeg"
    ? hasPrefix(0xff, 0xd8, 0xff)
    : mimeType === "image/png"
      ? hasPrefix(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)
      : hasPrefix(0x25, 0x50, 0x44, 0x46, 0x2d);
  if (!valid) {
    throw new ConstructionDomainError("INVALID_PARAMETER", "证照文件内容与声明格式不一致");
  }
}
