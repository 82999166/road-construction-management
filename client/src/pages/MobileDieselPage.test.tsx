import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./MobileDieselPage.tsx", import.meta.url), "utf8");

describe("移动柴油管理操作窗口", () => {
  it("在已授权时提供真实柴油领用登记，而不是仅展示只读台账", () => {
    expect(source).toContain("canCreateRefuel");
    expect(source).toContain("登记柴油领用");
    expect(source).toContain("mobileCreateRefuel");
    expect(source).toContain("mobileRefuelOptions");
  });

  it("强制使用后置相机、水印证据和柴油专用影像来源", () => {
    expect(source).toContain('facingMode: { ideal: "environment" }');
    expect(source).toContain("createWatermarkedDieselImage");
    expect(source).toContain('sourceType: "diesel_receipt"');
    expect(source).toContain("柴油领用必须使用后置相机直拍加油表照片");
    expect(source).not.toContain('type="file"');
  });

  it("在上传影像前提示近期相同资源与油量的重复记录，并禁用再次记账", () => {
    expect(source).toContain("recentDuplicateRefuel");
    expect(source).toContain("DUPLICATE_REFUEL_WINDOW_MILLISECONDS");
    expect(source).toContain("为防止重复入账，本次保存已禁用");
    expect(source).toContain("Boolean(recentDuplicateRefuel)");
  });

  it("默认使用手机系统时间，并通过共享中国时区工具展示已保存的柴油记录", () => {
    expect(source).toContain('import { formatChinaDateTime, toDeviceDateTimeInput } from "@/lib/businessTime"');
    expect(source).toContain("refueledAt: toDeviceDateTimeInput()");
    expect(source).toContain("formatChinaDateTime(record.refueledAt)");
    expect(source).not.toContain("refueledAt: new Date().toISOString().slice(0, 16)");
  });

  it("未知柴油领用状态使用中文安全回退，不将内部枚举展示给用户", () => {
    expect(source).toContain('} as Record<string, string>)[status] ?? "待处理"');
  });

  it("提供当天/本月/全部时间维度与按车辆、按机械的筛选条件", () => {
    expect(source).toContain('useState<"day" | "month" | "all">("day")');
    expect(source).toContain('["day", "当天"], ["month", "本月"], ["all", "全部"]');
    expect(source).toContain('["all", "全部"], ["vehicle", "车辆"], ["machine", "机械"]');
    expect(source).toContain("diesel-asset-select");
    expect(source).toContain("vehicleId:");
    expect(source).toContain("machineId:");
  });

  it("列表标题随筛选展示，默认显示当天加油记录", () => {
    expect(source).toContain('"当天加油记录"');
    expect(source).toContain('"本月加油记录"');
    expect(source).toContain('"全部加油记录"');
  });

  it("点进记录可查看加油详情，并展示当天、当月与累计三档汇总", () => {
    expect(source).toContain("mobileRecordDetail");
    expect(source).toContain("setDetailRecordId(record.id)");
    expect(source).toContain("当天汇总");
    expect(source).toContain("当月汇总");
    expect(source).toContain("累计汇总");
    expect(source).toContain("汇总口径：该");
  });
});
