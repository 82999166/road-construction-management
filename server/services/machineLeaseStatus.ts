export type MachineLeaseStatusKind = "paused" | "stopped";

export type MachineLeaseStatusPeriod = {
  status: MachineLeaseStatusKind;
  startsOn: string;
  endsOn: string | null;
};

export type MachineLeaseBillingType = "monthly" | "daily" | "hourly" | "shift";

export type MachineLeaseBillingRule = {
  billingType: MachineLeaseBillingType;
  rate: number;
  effectiveFrom: string;
  effectiveTo?: string | null;
};

export type MachineLeaseBillingDay = {
  date: string;
  billingType: MachineLeaseBillingType | null;
  rate: number;
  status: "billable" | "paused" | "stopped" | "unpriced";
  billableUnits: number;
  amount: number;
  ruleEffectiveFrom: string | null;
};

const DAY_MS = 86_400_000;

function dateValue(value: string) {
  return new Date(`${value}T00:00:00Z`).getTime();
}

function daysBetween(start: string, endExclusive: string) {
  return Math.max(0, Math.round((dateValue(endExclusive) - dateValue(start)) / DAY_MS));
}

function addDays(value: string, amount: number) {
  return new Date(dateValue(value) + amount * DAY_MS).toISOString().slice(0, 10);
}

function daysInMonth(value: string) {
  const [year, month] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** 暂停区间恢复当天起重新计租；停止区间没有恢复日，一直覆盖到期末。 */
export function machineLeasePeriodCoversDate(
  period: MachineLeaseStatusPeriod,
  date: string
) {
  if (period.startsOn > date) return false;
  if (!period.endsOn) return true;
  return period.status === "paused" ? period.endsOn > date : period.endsOn >= date;
}

/**
 * 按自然日生成租金账单。账单截止日期包含当天；暂停区间恢复当天起重新计租，
 * 停止区间没有恢复日。详情页合计与租金状态服务使用同一套日期口径。
 */
export function buildMachineLeaseBillingDays(input: {
  startOn: string;
  endOn: string;
  rules: MachineLeaseBillingRule[];
  periods: MachineLeaseStatusPeriod[];
  usageByDate?: Record<string, number>;
}) {
  const result: MachineLeaseBillingDay[] = [];
  const totalDays = daysBetween(input.startOn, addDays(input.endOn, 1));
  for (let offset = 0; offset < totalDays; offset += 1) {
    const date = addDays(input.startOn, offset);
    const matchingPeriods = input.periods.filter(item =>
      machineLeasePeriodCoversDate(item, date)
    );
    const sortedPeriods = matchingPeriods.sort((left, right) => {
      if (left.status !== right.status)
        return left.status === "stopped" ? -1 : 1;
      return right.startsOn.localeCompare(left.startsOn);
    });
    const period: MachineLeaseStatusPeriod | undefined = sortedPeriods[0];
    const rule = input.rules
      .filter(
        item =>
          item.effectiveFrom <= date &&
          (!item.effectiveTo || item.effectiveTo >= date)
      )
      .sort((left, right) => right.effectiveFrom.localeCompare(left.effectiveFrom))[0];
    const status: MachineLeaseBillingDay["status"] = period?.status ?? (rule ? "billable" : "unpriced");
    const usageUnits = Math.max(0, input.usageByDate?.[date] ?? 0);
    let amount = 0;
    let billableUnits = 0;
    if (!period && rule) {
      billableUnits =
        rule.billingType === "monthly"
          ? 1 / daysInMonth(date)
          : rule.billingType === "daily"
            ? 1
            : usageUnits;
      amount = roundMoney(rule.rate * billableUnits);
    }
    result.push({
      date,
      billingType: rule?.billingType ?? null,
      rate: rule?.rate ?? 0,
      status,
      billableUnits: Math.round(billableUnits * 10000) / 10000,
      amount,
      ruleEffectiveFrom: rule?.effectiveFrom ?? null,
    });
  }
  return result;
}

/** 计算左闭右开业务日期区间内被暂停或停止的日期，区间相交日期只计一次。 */
export function calculateMachineLeaseStatusSummary(input: {
  periodStart: string;
  periodEndExclusive: string;
  periods: MachineLeaseStatusPeriod[];
}) {
  const totalDays = daysBetween(input.periodStart, input.periodEndExclusive);
  const covered = new Set<number>();
  for (const period of input.periods) {
    const start = Math.max(dateValue(input.periodStart), dateValue(period.startsOn));
    const end = period.endsOn
      ? Math.min(
          dateValue(input.periodEndExclusive),
          dateValue(period.endsOn) + (period.status === "paused" ? 0 : DAY_MS)
        )
      : dateValue(input.periodEndExclusive);
    for (let cursor = start; cursor < end; cursor += DAY_MS) {
      covered.add(Math.round((cursor - dateValue(input.periodStart)) / DAY_MS));
    }
  }
  const pausedDays = Math.min(totalDays, covered.size);
  return {
    totalDays,
    pausedDays,
    billableDays: Math.max(0, totalDays - pausedDays),
    billableRatio: totalDays ? Math.max(0, totalDays - pausedDays) / totalDays : 0,
    fullyStopped: totalDays > 0 && pausedDays >= totalDays,
  };
}

export type MachineMonthlyStatementInput = {
  billingType: MachineLeaseBillingType;
  rate: number;
  /** 当月日历天数。月租、日租按此扣暂停/停止天数，不能用手填作业天数代替。 */
  periodDays: number;
  /** 当月暂停或停止覆盖的日历天数，含暂停起止当天，不含恢复当天。 */
  pausedDays: number;
  overtimeHourlyRate: number;
  /** 仅小时租、台班租使用；月租和日租忽略该值，避免暂停月仍按出勤天数计租。 */
  machineWorkDays: number;
  machineOvertimeHours: number;
  driverMonthlyWage: number;
  driverWorkDays: number;
  driverOvertimeHours: number;
  repairAmount: number;
  fuelLiters: number;
  fuelAmount: number;
};

/**
 * 机械月结产值。
 * 月租、日租按自然月日历扣暂停/停止天数：暂停当天不计，恢复当天起重新计租。
 * 小时租、台班租没有日历租金，只按实际用量计费，因此用量为 0 时租金为 0。
 * 司机工资仍按实际出勤，不因机械暂停自动清零。
 */
export function calculateMachineMonthlyStatement(input: MachineMonthlyStatementInput) {
  const periodDays = Math.max(0, input.periodDays);
  const pausedDays = Math.min(periodDays, Math.max(0, input.pausedDays));
  const billableDays = Math.max(0, periodDays - pausedDays);
  const billableRatio = periodDays ? billableDays / periodDays : 0;
  const machineBaseOutput =
    input.billingType === "monthly"
      ? roundMoney(input.rate * billableRatio)
      : input.billingType === "daily"
        ? roundMoney(input.rate * billableDays)
        : roundMoney(input.rate * Math.max(0, input.machineWorkDays));
  const machineOvertimeRate =
    input.overtimeHourlyRate > 0
      ? input.overtimeHourlyRate
      : input.billingType === "monthly"
        ? input.rate / 30 / 10
        : 0;
  const machineOvertimeOutput = roundMoney(
    machineOvertimeRate * Math.max(0, input.machineOvertimeHours)
  );
  const totalOutput = roundMoney(machineBaseOutput + machineOvertimeOutput);
  const driverBaseWage = roundMoney(
    (input.driverMonthlyWage / 30) * Math.max(0, input.driverWorkDays)
  );
  const driverOvertimeWage = roundMoney(
    (input.driverMonthlyWage / 30 / 10) * Math.max(0, input.driverOvertimeHours)
  );
  const driverTotalWage = roundMoney(driverBaseWage + driverOvertimeWage);
  /** 会计模板的“机械分成”口径不扣油费： (总产值 - 司机总工资 - 维修费) ÷ 2。油耗和油费单列审计。 */
  const shareBaseAmount = roundMoney(
    totalOutput - driverTotalWage - input.repairAmount
  );
  const machineShareAmount = roundMoney(shareBaseAmount / 2);
  const deductionAmount = roundMoney(
    driverTotalWage + input.repairAmount + input.fuelAmount
  );
  return {
    periodDays,
    pausedDays,
    billableDays,
    billableRatio,
    machineBaseOutput,
    machineOvertimeOutput,
    totalOutput,
    driverOvertimeWage,
    driverTotalWage,
    repairAmount: roundMoney(input.repairAmount),
    fuelLiters: roundMoney(input.fuelLiters),
    fuelAmount: roundMoney(input.fuelAmount),
    deductionAmount,
    shareBaseAmount,
    machineShareAmount,
  };
}

/** 将租赁用量按当期可计租比例折算，保证暂停/停止不会继续产生租金。 */
export function calculateMachineLeaseAmount(input: {
  billingType: MachineLeaseBillingType;
  rate: number;
  usageUnits: number;
  periodStart: string;
  periodEndExclusive: string;
  periods: MachineLeaseStatusPeriod[];
}) {
  const status = calculateMachineLeaseStatusSummary(input);
  // 月租、日租按日历扣暂停/停止天数。小时租和台班没有日历租金，
  // 暂停或停止期间不应再按剩余比例折算用量，避免暂停月继续产生租金。
  const monthlyOrDailyUnits = input.billingType === "monthly"
    ? status.billableRatio
    : input.billingType === "daily"
      ? status.billableDays
      : status.fullyStopped ? 0 : input.usageUnits;
  return {
    ...status,
    billableUsageUnits: Math.round(monthlyOrDailyUnits * 100) / 100,
    leaseAmount: Math.round(input.rate * monthlyOrDailyUnits * 100) / 100,
  };
}
