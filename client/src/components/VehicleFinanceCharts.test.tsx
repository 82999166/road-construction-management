import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import { describe, expect, it } from "vitest";
import { VehicleFinanceCharts } from "./VehicleFinanceCharts";

const summary = {
  fuelLiters: 120,
  fuelAmount: 900,
  confirmedTransportAmount: 5000,
  coveredCostAmount: 1500,
  netIncome: 3500,
  distanceKm: 400,
  fuelCostRatio: 18,
  fuelLitersPerKm: 0.3,
};

const rows = [
  {
    date: "2026-08-02",
    fuelLiters: 80,
    fuelAmount: 600,
    confirmedTransportAmount: 3000,
    coveredCostAmount: 900,
    netIncome: 2100,
    distanceKm: 250,
    fuelLitersPerKm: 0.32,
    fuelCostPerKm: 2.4,
  },
  {
    date: "2026-08-01",
    fuelLiters: 40,
    fuelAmount: 300,
    confirmedTransportAmount: 2000,
    coveredCostAmount: 600,
    netIncome: 1400,
    distanceKm: 150,
    fuelLitersPerKm: 0.2667,
    fuelCostPerKm: 2,
  },
];

describe("车辆设备详情费用图表", () => {
  it("按日/月渲染柴油、油耗、利润三张图并给出汇总与口径说明", () => {
    const html = renderToStaticMarkup(
      <VehicleFinanceCharts
        rows={rows}
        summary={summary}
        view="daily"
        period="2026-08"
      />
    );
    expect(html).toContain("柴油管理 · 油量与油费");
    expect(html).toContain("油耗 · 登记指标");
    expect(html).toContain("利润 · 收入与成本");
    expect(html).toContain("本期加油 120.00 升 · 油费 ¥900.00 · 占已核定运费 18.00%");
    expect(html).toContain("本期登记里程 400.00 公里 · 登记油耗 30.00 L/100km");
    expect(html).toContain("经营差额 ¥3,500.00");
    expect(html).toContain("不代表公司净利润");
  });

  it("没有真实记录时三张图显示空态而不是伪造曲线", () => {
    const html = renderToStaticMarkup(
      <VehicleFinanceCharts
        rows={[]}
        summary={{
          ...summary,
          fuelLiters: 0,
          fuelAmount: 0,
          confirmedTransportAmount: 0,
          coveredCostAmount: 0,
          netIncome: 0,
          distanceKm: 0,
          fuelCostRatio: null,
          fuelLitersPerKm: null,
        }}
        view="monthly"
        period="2026-08"
      />
    );
    expect(html.match(/所选期间暂无可绘制的真实记录/g)?.length).toBe(3);
  });

  it("车辆详情费用页签接入图表且仍保留原费用报表", () => {
    const detail = readFileSync(
      new URL("./VehicleManagementDetail.tsx", import.meta.url),
      "utf8"
    );
    expect(detail).toContain('import { VehicleFinanceCharts } from "./VehicleFinanceCharts"');
    expect(detail).toContain("rows={view === \"daily\" ? a.daily : a.monthly}");
    expect(detail).toContain("summary={a.summary}");
    expect(detail).toContain("单车本期每日费用");
  });
});
