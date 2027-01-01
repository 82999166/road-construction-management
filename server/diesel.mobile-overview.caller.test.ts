import { getTableName } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 移动柴油台账筛选与单条记录详情的真实 caller 测试。
 * 全部基础设施隔离；不连接 MySQL、不写业务、不发通知。
 */
const mocks = vi.hoisted(() => ({
  db: vi.fn(),
  scope: vi.fn(),
  permission: vi.fn(),
  dataScope: vi.fn(),
}));
vi.mock("./db", () => ({ getDb: async (...args: any[]) => mocks.db(...args) }));
vi.mock("./access", async original => ({
  ...(await original<typeof import("./access")>()),
  assertProjectInCurrentScope: mocks.scope,
  getRoleOperationPermissionDecision: mocks.permission,
  getCurrentDataScope: mocks.dataScope,
}));
vi.mock("./services/refuelCompletionNotifier", () => ({
  notifyRefuelCompletedSafely: vi.fn(),
}));
import { dieselRouter } from "./routers/diesel";

const ctx: any = {
  user: { id: 9, name: "合成查看员", role: "user", loginMethod: "manus", status: "active" },
  req: { headers: {} }, res: {},
};

function chinaDateText(date: Date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function atChinaTime(dateText: string, time: string) {
  return new Date(`${dateText}T${time}+08:00`);
}

function makeRecord(overrides: Record<string, unknown>) {
  return {
    projectId: 3,
    recordNo: "D-000",
    assetType: "vehicle",
    vehicleId: 13,
    machineId: null,
    machineCostSourceId: null,
    supplyMethod: "project_supply",
    stationOrSupplierName: null,
    liters: "10",
    amount: "86.10",
    appliedUnitPrice: "8.61",
    actualUnitPrice: null,
    deductFromFreight: false,
    status: "approved",
    meterReading: null,
    receiptNo: null,
    remarks: null,
    evidenceId: 6,
    updatedAt: new Date(),
    ...overrides,
  };
}

/** 按查询顺序返回固定行集的只读数据库替身；where/orderBy 条件由上层逻辑保证。 */
function database(rows: Record<string, any[]>) {
  const db: any = { state: rows };
  const chain = (list: any[], projection?: any) => {
    const result: any = {
      then: (ok: any, fail: any) =>
        Promise.resolve(
          projection && typeof projection === "object" && !Array.isArray(projection)
            ? list.map((row: any) =>
                Object.fromEntries(
                  Object.entries(projection).map(([key, column]) => [
                    key,
                    row[(column as any)?.name ?? key],
                  ])
                )
              )
            : list
        ).then(ok, fail),
    };
    for (const name of ["where", "orderBy", "limit"]) result[name] = () => result;
    return result;
  };
  db.select = (projection?: any) => ({
    from: (table: any) => chain(rows[getTableName(table)] ?? [], projection),
  });
  return db;
}

describe("移动柴油台账筛选与记录详情", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-04-15T02:00:00Z"));
    vi.resetAllMocks();
    mocks.scope.mockResolvedValue(undefined);
    mocks.permission.mockResolvedValue({ allowed: true, hasDetailedPermissions: true });
    mocks.dataScope.mockResolvedValue({ userId: 9, hasAllProjects: true, projectIds: [], organizationIds: [] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("台账视图返回项目内车辆与机械资源清单，记录携带资源名称", async () => {
    const today = chinaDateText(new Date());
    mocks.db.mockResolvedValue(
      database({
        projects: [{ id: 3, name: "测试项目", organizationId: null, status: "active" }],
        transport_vehicles: [{ id: 13, projectId: 3, plateNo: "湘A12345" }],
        machines: [{ id: 21, projectId: 3, name: "挖掘机", code: "JX-001" }],
        diesel_refuel_records: [
          makeRecord({ id: 100, recordNo: "D-100", refueledAt: atChinaTime(today, "08:00:00") }),
        ],
      })
    );

    const overview = await dieselRouter
      .createCaller(ctx)
      .mobileOverview({ projectId: 3, dateFrom: today, dateTo: today, vehicleId: 13 });

    expect(overview.assets).toEqual([
      { id: 13, type: "vehicle", label: "湘A12345" },
      { id: 21, type: "machine", label: "挖掘机 · JX-001" },
    ]);
    expect(overview.records).toHaveLength(1);
    expect(overview.records[0].assetLabel).toBe("湘A12345");
  });

  it("机械加油记录详情返回“名称 · 编码”格式标签，且按机械维度汇总", async () => {
    const today = chinaDateText(new Date());
    const monthStart = `${today.slice(0, 7)}-01`;
    mocks.db.mockResolvedValue(
      database({
        projects: [{ id: 3, name: "测试项目", organizationId: null, status: "active" }],
        transport_vehicles: [],
        machines: [{ id: 21, projectId: 3, name: "挖掘机", code: "JX-001" }],
        diesel_refuel_records: [
          makeRecord({
            id: 200,
            recordNo: "D-200",
            assetType: "machine",
            vehicleId: null,
            machineId: 21,
            liters: "30",
            amount: "258.30",
            refueledAt: atChinaTime(today, "09:00:00"),
          }),
          makeRecord({
            id: 201,
            recordNo: "D-201",
            assetType: "machine",
            vehicleId: null,
            machineId: 21,
            liters: "12",
            amount: "103.32",
            refueledAt: atChinaTime(monthStart, "10:00:00"),
          }),
        ],
      })
    );

    const detail = await dieselRouter
      .createCaller(ctx)
      .mobileRecordDetail({ projectId: 3, recordId: 200 });
    expect(detail.record.assetLabel).toBe("挖掘机 · JX-001");
    expect(detail.assetSummary.today.count).toBe(1);
    expect(detail.assetSummary.today.liters).toBe(30);
    expect(detail.assetSummary.today.amount).toBeCloseTo(258.3, 2);
    expect(detail.assetSummary.month.count).toBe(2);
    expect(detail.assetSummary.month.liters).toBe(42);
    expect(detail.assetSummary.month.amount).toBeCloseTo(361.62, 2);
    expect(detail.assetSummary.all.count).toBe(2);
    expect(detail.assetSummary.all.liters).toBe(42);
    expect(detail.assetSummary.all.amount).toBeCloseTo(361.62, 2);
  });

  it("台账汇总与记录详情均基于有效记录口径，作废记录只保留审计状态", async () => {
    const today = chinaDateText(new Date());
    const monthStart = `${today.slice(0, 7)}-01`;
    const lastMonthMid = new Date(
      atChinaTime(monthStart, "09:00:00").getTime() - 14 * 86_400_000
    );
    const records = [
      makeRecord({ id: 100, recordNo: "D-100", liters: "10", amount: "86.10", refueledAt: atChinaTime(today, "08:00:00") }),
      makeRecord({ id: 101, recordNo: "D-101", liters: "20", amount: "172.20", refueledAt: atChinaTime(today, "14:30:00") }),
      makeRecord({ id: 102, recordNo: "D-102", liters: "5", amount: "43.05", refueledAt: atChinaTime(monthStart, "09:00:00") }),
      makeRecord({ id: 103, recordNo: "D-103", liters: "40", amount: "344.40", refueledAt: lastMonthMid }),
      makeRecord({ id: 104, recordNo: "D-104", liters: "99", amount: "851.39", status: "void", refueledAt: atChinaTime(today, "10:00:00") }),
    ];
    mocks.db.mockResolvedValue(
      database({
        projects: [{ id: 3, name: "测试项目", organizationId: null, status: "active" }],
        transport_vehicles: [{ id: 13, projectId: 3, plateNo: "湘A12345" }],
        machines: [],
        diesel_refuel_records: records,
      })
    );

    const overview = await dieselRouter
      .createCaller(ctx)
      .mobileOverview({ projectId: 3, dateFrom: today, dateTo: today, vehicleId: 13 });
    // 台账汇总在应用层排除作废记录：10 + 20 + 5 + 40 = 75L，99L 作废不计入。
    expect(overview.summary.totalLiters).toBe(75);
    expect(overview.summary.totalAmount).toBeCloseTo(645.75, 2);
    // 作废记录仍在列表中保留审计状态，供人工核对。
    expect(overview.records.map(row => row.status)).toContain("void");
  });

  it("记录详情返回当天、当月与累计三档汇总", async () => {
    const today = chinaDateText(new Date());
    const monthStart = `${today.slice(0, 7)}-01`;
    const lastMonthMid = new Date(
      atChinaTime(monthStart, "09:00:00").getTime() - 14 * 86_400_000
    );
    mocks.db.mockResolvedValue(
      database({
        projects: [{ id: 3, name: "测试项目", organizationId: null, status: "active" }],
        transport_vehicles: [{ id: 13, projectId: 3, plateNo: "湘A12345" }],
        machines: [],
        diesel_refuel_records: [
          // 详情目标：今天上午，车辆 13。
          makeRecord({ id: 100, recordNo: "D-100", liters: "10", amount: "86.10", refueledAt: atChinaTime(today, "08:00:00") }),
          // 今天下午另一笔。
          makeRecord({ id: 101, recordNo: "D-101", liters: "20", amount: "172.20", refueledAt: atChinaTime(today, "14:30:00") }),
          // 本月 1 号一笔。
          makeRecord({ id: 102, recordNo: "D-102", liters: "5", amount: "43.05", refueledAt: atChinaTime(monthStart, "09:00:00") }),
          // 上月中一笔：进当月与累计但不进当天汇总。
          makeRecord({ id: 103, recordNo: "D-103", liters: "40", amount: "344.40", refueledAt: lastMonthMid }),
        ],
      })
    );

    const detail = await dieselRouter
      .createCaller(ctx)
      .mobileRecordDetail({ projectId: 3, recordId: 100 });

    expect(detail.record.recordNo).toBe("D-100");
    expect(detail.record.assetLabel).toBe("湘A12345");
    expect(detail.assetSummary.today.count).toBe(2);
    expect(detail.assetSummary.today.liters).toBe(30);
    expect(detail.assetSummary.today.amount).toBeCloseTo(258.3, 2);
    expect(detail.assetSummary.month.count).toBe(3);
    expect(detail.assetSummary.month.liters).toBe(35);
    expect(detail.assetSummary.month.amount).toBeCloseTo(301.35, 2);
    expect(detail.assetSummary.all.count).toBe(4);
    expect(detail.assetSummary.all.liters).toBe(75);
    expect(detail.assetSummary.all.amount).toBeCloseTo(645.75, 2);
  });

  it("记录不在当前项目范围时返回可读错误，且不允许无台账权限的账号读取详情", async () => {
    mocks.db.mockResolvedValue(
      database({
        projects: [{ id: 3, name: "测试项目", organizationId: null, status: "active" }],
        transport_vehicles: [],
        machines: [],
        diesel_refuel_records: [],
      })
    );
    await expect(
      dieselRouter.createCaller(ctx).mobileRecordDetail({ projectId: 3, recordId: 999 })
    ).rejects.toMatchObject({ message: "柴油记录不存在或不在当前项目范围内" });

    mocks.permission.mockResolvedValue({ allowed: false, hasDetailedPermissions: true });
    await expect(
      dieselRouter.createCaller(ctx).mobileRecordDetail({ projectId: 3, recordId: 1 })
    ).rejects.toMatchObject({ message: "当前账号未被授予柴油台账查看权限" });
  });
});
