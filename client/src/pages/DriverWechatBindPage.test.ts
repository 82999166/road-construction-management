import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const pageSource = readFileSync("client/src/pages/DriverWechatBindPage.tsx", "utf8");
const vehicleWorkspaceSource = readFileSync(
  "client/src/components/VehicleManagementWorkspace.tsx",
  "utf8"
);
const appSource = readFileSync("client/src/App.tsx", "utf8");

describe("司机微信绑定前端入口", () => {
  it("提供公开司机绑定页面，完成绑定后只进入司机本人工作台", () => {
    expect(appSource).toContain("/driver-wechat-bind");
    expect(appSource).toContain("/driver-portal");
    expect(pageSource).toContain("driverBindingStatus");
    expect(pageSource).toContain("completeDriverBinding");
    expect(pageSource).toContain("账号开通并绑定成功");
    expect(pageSource).toContain("手机号就是您的移动端登录账号");
    expect(pageSource).toContain("查看我的运费账单");
  });

  it("后台车辆台账展示司机微信绑定状态，并仅向超级管理员提供解绑入口", () => {
    expect(vehicleWorkspaceSource).toContain("司机微信");
    expect(vehicleWorkspaceSource).toContain("微信已绑定");
    expect(vehicleWorkspaceSource).toContain("微信未绑定");
    expect(vehicleWorkspaceSource).toContain("revokeDriverWechatBinding");
    expect(vehicleWorkspaceSource).toContain("解绑微信");
    expect(vehicleWorkspaceSource).toContain("isSuperAdmin");
    expect(vehicleWorkspaceSource).toContain("确认解除司机微信绑定？");
  });

  it("司机端账单展示柴油、已付费用、未付费用和结算单", () => {
    const portalSource = readFileSync("client/src/pages/DriverPortalPage.tsx", "utf8");
    expect(portalSource).toContain("driverPortalSummary");
    expect(portalSource).toContain("已付费用");
    expect(portalSource).toContain("未付费用");
    expect(portalSource).toContain("柴油扣款明细");
    expect(portalSource).toContain("待结算运费");
    expect(portalSource).toContain("费用结算单");
  });
});
