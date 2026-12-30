import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import { describe, expect, it } from "vitest";
import { MachineFinanceCharts } from "./MachineFinanceCharts";

const daily = [
  {
    date: "2026-08-02",
    fuelLiters: 60,
    fuelAmount: 450,
    workHours: 8,
    outputAmount: 4000,
    totalExpense: 1500,
    netIncome: 2500,
  },
  {
    date: "2026-08-01",
    fuelLiters: 40,
    fuelAmount: 300,
    workHours: 5,
    outputAmount: 3000,
    totalExpense: 1000,
    netIncome: 2000,
  },
];

describe("机械管理设备详情图表", () => {
  it("渲染柴油、油耗、利润三张图并给出登记口径汇总", () => {
    const html = renderToStaticMarkup(
      <MachineFinanceCharts daily={daily} monthly={[]} period="2026-08" />
    );
    expect(html).toContain("柴油管理 · 油量与油费");
    expect(html).toContain("油耗 · 每工作小时");
    expect(html).toContain("利润 · 产值与费用");
    expect(html).toContain("本期加油 100.00 升 · 油费 ¥750.00 · 占产值 10.71%");
    expect(html).toContain(
      "本期作业工时 13.00 小时 · 单位油耗 7.69 L/h · 油费 57.69 元/h"
    );
    expect(html).toContain(
      "本期产值 ¥7,000.00 · 总费用 ¥2,500.00 · 净差额 ¥4,500.00"
    );
    expect(html).toContain("本期每日");
    expect(html).toContain("历史各月");
    expect(html).toContain("不代表公司净利润");
  });

  it("没有工时和费用记录时显示空态而不是伪造曲线", () => {
    const html = renderToStaticMarkup(
      <MachineFinanceCharts daily={[]} monthly={[]} period="2026-08" />
    );
    expect(html).toContain("本期未登记作业工时，暂无法计算单位油耗");
    expect(html.match(/所选期间暂无可绘制的真实记录/g)?.length).toBe(2);
  });

  it("PC 与移动端机械详情均接入油耗利润图表", () => {
    const pc = readFileSync(
      new URL("./MachineryWorkspace.tsx", import.meta.url),
      "utf8"
    );
    expect(pc).toContain('import { MachineFinanceCharts } from "@/components/MachineFinanceCharts"');
    expect(pc).toContain("daily={analysis.data.daily}");
    expect(pc).toContain("monthly={analysis.data.monthly}");
    const mobile = readFileSync(
      new URL("../pages/MobileMachineryPage.tsx", import.meta.url),
      "utf8"
    );
    expect(mobile).toContain('import { MachineFinanceCharts } from "@/components/MachineFinanceCharts"');
    expect(mobile).toContain("daily={machineAnalysis.data.daily}");
    expect(mobile).toContain("monthly={machineAnalysis.data.monthly}");
  });
});
