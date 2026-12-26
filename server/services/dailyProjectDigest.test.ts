import { describe, expect, it, vi } from "vitest";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import { getTableName } from "drizzle-orm";

const captured: Array<{ table: string; sql: string; params: unknown[] }> = [];
vi.mock("../db", () => ({
  getDb: async () => ({
    select: () => ({
      from: (table: unknown) => ({
        where: (condition: unknown) => {
          const query = new MySqlDialect().sqlToQuery(condition as never);
          captured.push({
            table: getTableName(table as never),
            sql: query.sql,
            params: query.params,
          });
          return Promise.resolve([]);
        },
      }),
    }),
  }),
}));

import { buildProjectDailyDigest } from "./dailyProjectDigest";

describe("每日项目汇总业务日边界", () => {
  it("财务、计量和运输统一按北京时间整日查询，施工日报按 DATE 自然日查询", async () => {
    captured.length = 0;
    await buildProjectDailyDigest({ id: 7, name: "测试项目" }, "2026-11-01");

    const byTable = (name: string) => {
      const row = captured.find(item => item.table === name);
      expect(row, name).toBeDefined();
      return row!;
    };
    const expectedStart = "2026-10-31 16:00:00.000";
    const expectedEnd = "2026-11-01 16:00:00.000";
    for (const [table, column] of [
      ["financial_records", "occurredAt"],
      ["measurement_claims", "createdAt"],
      ["transport_trips", "startAt"],
    ] as const) {
      const row = byTable(table);
      expect(row.sql).toContain(column);
      const times = row.params.filter(
        (value): value is string =>
          typeof value === "string" && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(value)
      );
      expect(times).toEqual([expectedStart, expectedEnd]);
    }

    const reports = byTable("construction_daily_reports");
    expect(reports.sql).toContain("reportDate");
    expect(
      reports.params.some(
        value =>
          (value instanceof Date &&
            value.toISOString() === "2026-11-01T00:00:00.000Z") ||
          value === "2026-11-01"
      )
    ).toBe(true);
  });
});
