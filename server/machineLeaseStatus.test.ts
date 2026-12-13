import { describe, expect, it } from "vitest";
import {
  buildMachineLeaseBillingDays,
  calculateMachineLeaseAmount,
  calculateMachineLeaseStatusSummary,
} from "./services/machineLeaseStatus";

describe("machine lease status calculation", () => {
  it("无状态时整月全额计租", () => {
    const result = calculateMachineLeaseStatusSummary({
      periodStart: "2026-02-01",
      periodEndExclusive: "2026-03-01",
      periods: [],
    });
    expect(result).toMatchObject({
      totalDays: 28,
      pausedDays: 0,
      billableDays: 28,
      billableRatio: 1,
      fullyStopped: false,
    });
  });

  it.each([
    ["2026-02-01", "2026-03-01", 28],
    ["2026-04-01", "2026-05-01", 30],
    ["2026-05-01", "2026-06-01", 31],
  ])("按自然月计算 %s 到 %s", (start, end, days) => {
    const result = calculateMachineLeaseStatusSummary({
      periodStart: start,
      periodEndExclusive: end,
      periods: [],
    });
    expect(result.totalDays).toBe(days);
  });

  it("部分暂停，结束日期当天仍暂停", () => {
    const result = calculateMachineLeaseStatusSummary({
      periodStart: "2026-05-01",
      periodEndExclusive: "2026-06-01",
      periods: [{ status: "paused", startsOn: "2026-05-10", endsOn: "2026-05-12" }],
    });
    expect(result).toMatchObject({ pausedDays: 3, billableDays: 28 });
  });

  it("完整月份暂停时不计租", () => {
    const result = calculateMachineLeaseAmount({
      billingType: "monthly",
      rate: 31000,
      usageUnits: 1,
      periodStart: "2026-05-01",
      periodEndExclusive: "2026-06-01",
      periods: [{ status: "paused", startsOn: "2026-04-20", endsOn: "2026-06-05" }],
    });
    expect(result).toMatchObject({ pausedDays: 31, billableDays: 0, leaseAmount: 0, fullyStopped: true });
  });

  it("永久停止从生效日起覆盖到期间末", () => {
    const result = calculateMachineLeaseAmount({
      billingType: "monthly",
      rate: 28000,
      usageUnits: 1,
      periodStart: "2026-05-01",
      periodEndExclusive: "2026-06-01",
      periods: [{ status: "stopped", startsOn: "2026-05-15", endsOn: null }],
    });
    expect(result.pausedDays).toBe(17);
    expect(result.billableDays).toBe(14);
    expect(result.leaseAmount).toBe(12645.16);
  });

  it("重叠暂停区间只计算一次", () => {
    const result = calculateMachineLeaseStatusSummary({
      periodStart: "2026-05-01",
      periodEndExclusive: "2026-06-01",
      periods: [
        { status: "paused", startsOn: "2026-05-05", endsOn: "2026-05-12" },
        { status: "paused", startsOn: "2026-05-10", endsOn: "2026-05-15" },
      ],
    });
    expect(result.pausedDays).toBe(11);
  });

  it("日租按有效天数，小时和台班按有效比例折算", () => {
    const common = {
      periodStart: "2026-05-01",
      periodEndExclusive: "2026-06-01",
      periods: [{ status: "paused" as const, startsOn: "2026-05-11", endsOn: "2026-05-20" }],
    };
    expect(calculateMachineLeaseAmount({ ...common, billingType: "daily", rate: 1000, usageUnits: 0 }).leaseAmount).toBe(21000);
    expect(calculateMachineLeaseAmount({ ...common, billingType: "hourly", rate: 100, usageUnits: 80 }).leaseAmount).toBeCloseTo(5419.35, 2);
    expect(calculateMachineLeaseAmount({ ...common, billingType: "shift", rate: 500, usageUnits: 12 }).leaseAmount).toBeCloseTo(4064.52, 2);
  });

  it("逐日账单按自然日折算月租，并将暂停和停止日期排除", () => {
    const rows = buildMachineLeaseBillingDays({
      startOn: "2026-02-27",
      endOn: "2026-03-03",
      rules: [{ billingType: "monthly", rate: 28000, effectiveFrom: "2026-02-01" }],
      periods: [
        { status: "paused", startsOn: "2026-02-28", endsOn: "2026-03-01" },
        { status: "stopped", startsOn: "2026-03-03", endsOn: null },
      ],
    });
    expect(rows).toHaveLength(5);
    expect(rows.map(row => row.status)).toEqual([
      "billable",
      "paused",
      "paused",
      "billable",
      "stopped",
    ]);
    expect(rows[0].amount).toBe(1000);
    expect(rows[3].amount).toBeCloseTo(903.23, 2);
    expect(rows[4].amount).toBe(0);
    expect(rows.reduce((sum, row) => sum + row.amount, 0)).toBeCloseTo(1903.23, 2);
  });

  it("计价规则变更按当日生效规则拆分，小时租只按实际用量计费", () => {
    const rows = buildMachineLeaseBillingDays({
      startOn: "2026-05-30",
      endOn: "2026-06-02",
      rules: [
        { billingType: "daily", rate: 500, effectiveFrom: "2026-05-01", effectiveTo: "2026-05-31" },
        { billingType: "hourly", rate: 80, effectiveFrom: "2026-06-01" },
      ],
      periods: [],
      usageByDate: { "2026-06-01": 3, "2026-06-02": 0 },
    });
    expect(rows.map(row => row.amount)).toEqual([500, 500, 240, 0]);
    expect(rows[2].billingType).toBe("hourly");
    expect(rows[3].status).toBe("billable");
  });
});
