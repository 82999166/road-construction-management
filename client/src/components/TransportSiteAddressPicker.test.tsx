import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("装卸土点（弃土点）地图选点与地址输入组件", () => {
  const pickerSource = readFileSync(
    new URL("./TransportSiteAddressPicker.tsx", import.meta.url),
    "utf8"
  );

  it("严格遵守中国地图合规与前端零密钥泄露规范", () => {
    expect(pickerSource).toContain("window._TMapSecurityConfig");
    expect(pickerSource).toContain('/_TMapService');
    expect(pickerSource).toContain('https://map.qq.com/api/gljs?v=1.exp');
    expect(pickerSource).not.toContain("?v=1.exp&key=");
    expect(pickerSource).not.toContain("TMap.setConfig");
    expect(pickerSource).not.toContain("mapStyleId");
    expect(pickerSource).not.toContain("mapapi.qq.com/web/lbs/glgljs/demo/images");
    expect(pickerSource).toContain("data:image/svg+xml;charset=utf-8,");
    expect(pickerSource).toContain('height: "340px"');
    expect(pickerSource).not.toMatch(/googleapis|openstreetmap|mapbox|leaflet/i);
  });

  it("同时支持地图选点、自动获取定位、关键词地点搜索与手动输入补充名称，且不展示原始经纬度", () => {
    expect(pickerSource).toContain("地图选点");
    expect(pickerSource).toContain("自动获取定位");
    expect(pickerSource).toContain("搜索地点");
    expect(pickerSource).toContain("确认使用该地址");
    expect(pickerSource).toContain("coordinates: nextAddress.trim() ? coordinates : null");
    expect(pickerSource).not.toContain("纬度 Latitude");
    expect(pickerSource).not.toContain("经度 Longitude");
  });

  it("PC 与手机端所有装土点/卸土点配置入口均统一接入地图选点与坐标透传", () => {
    const pcEditor = readFileSync(
      new URL("./TransportRouteConfigurationEditor.tsx", import.meta.url),
      "utf8"
    );
    const mobileManager = readFileSync(
      new URL("./MobileTransportSiteManager.tsx", import.meta.url),
      "utf8"
    );
    const mobilePage = readFileSync(
      new URL("../pages/MobileTransportPage.tsx", import.meta.url),
      "utf8"
    );

    for (const source of [pcEditor, mobileManager, mobilePage]) {
      expect(source).toContain("<TransportSiteAddressPicker");
      expect(source).toContain("coordinates?.latitude");
      expect(source).toContain("coordinates?.longitude");
    }
  });
});
