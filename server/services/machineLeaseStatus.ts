export type MachineLeaseStatusKind = "paused" | "stopped";

export type MachineLeaseStatusPeriod = {
  status: MachineLeaseStatusKind;
  startsOn: string;
  endsOn: string | null;
};

export type MachineLeaseBillingType = "monthly" | "daily" | "hourly" | "shift";

const DAY_MS = 86_400_000;

function dateValue(value: string) {
  return new Date(`${value}T00:00:00Z`).getTime();
}

function daysBetween(start: string, endExclusive: string) {
  return Math.max(0, Math.round((dateValue(endExclusive) - dateValue(start)) / DAY_MS));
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
