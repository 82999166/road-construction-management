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

/**
 * 按自然日生成租金账单。结束日期为包含当天的日期，暂停/停止优先于计价规则，
 * 这样详情页展示的合计可以与租金状态服务使用同一套左闭右开日期口径。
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
    const matchingPeriods = input.periods.filter(
      item => item.startsOn <= date && (!item.endsOn || item.endsOn >= date)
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
      ? Math.min(dateValue(input.periodEndExclusive), dateValue(period.endsOn) + DAY_MS)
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
  const monthlyOrDailyUnits = input.billingType === "monthly"
    ? status.billableRatio
    : input.billingType === "daily"
      ? status.billableDays
      : input.usageUnits * status.billableRatio;
  return {
    ...status,
    billableUsageUnits: Math.round(monthlyOrDailyUnits * 100) / 100,
    leaseAmount: Math.round(input.rate * monthlyOrDailyUnits * 100) / 100,
  };
}
