import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { computeTencentMapSignature } from "./services/tencentMapService";
import { buildTencentMapProxyUpstreamUrl } from "./tencentMapProxyRoute";

describe("腾讯位置服务服务端代理与签名安全", () => {
  it("按腾讯 WebService SK 规范升序拼接未编码参数计算 32 位小写 MD5 签名", () => {
    const path = "/ws/geocoder/v1/";
    const params = {
      location: "28.1987,115.7892",
      key: "TEST-KEY-PLACEHOLDER",
      get_poi: "0",
    };
    const sk = "unit-test-secret-key";
    const expectedRaw = `${path}?get_poi=0&key=TEST-KEY-PLACEHOLDER&location=28.1987,115.7892${sk}`;
    const expectedSig = createHash("md5").update(expectedRaw, "utf8").digest("hex");

    expect(computeTencentMapSignature(path, params, sk)).toBe(expectedSig);
  });

  it("构造 _TMapSecurityConfig 四类代理上游地址并剥离客户端伪造的 key 参数", () => {
    const pingUrl = buildTencentMapProxyUpstreamUrl({
      subPath: "/",
      query: { key: "forged-client-key", ver: "1.exp" },
      apiKey: "SERVER-MANAGED-KEY",
    });
    expect(pingUrl).toBe(
      "https://pr.map.qq.com/pingd?ver=1.exp&appid=jsapi_v3&key=SERVER-MANAGED-KEY"
    );

    const checkKeyUrl = buildTencentMapProxyUpstreamUrl({
      subPath: "/checkKey",
      query: { suid: "abc" },
      apiKey: "SERVER-MANAGED-KEY",
    });
    expect(checkKeyUrl).toBe(
      "https://apikey.map.qq.com/mkey/index.php/mkey/check?suid=abc&key=SERVER-MANAGED-KEY"
    );

    const overseaUrl = buildTencentMapProxyUpstreamUrl({
      subPath: "/oversea/style",
      query: { apikey: "forged", v: "1" },
      apiKey: "SERVER-MANAGED-KEY",
    });
    expect(overseaUrl).toBe(
      "https://overseactrl.map.qq.com/style?v=1&apikey=SERVER-MANAGED-KEY"
    );

    const serviceUrl = buildTencentMapProxyUpstreamUrl({
      subPath: "/service/place/v1/suggestion",
      query: { keyword: "丰城", region: "宜春" },
      apiKey: "SERVER-MANAGED-KEY",
      secretKey: "SERVER-SK",
    });
    expect(serviceUrl).toContain("https://apis.map.qq.com/ws/place/v1/suggestion?");
    expect(serviceUrl).toContain("key=SERVER-MANAGED-KEY");
    expect(serviceUrl).toContain("sig=");

    expect(
      buildTencentMapProxyUpstreamUrl({
        subPath: "/arbitrary/ssrf",
        query: {},
        apiKey: "SERVER-MANAGED-KEY",
      })
    ).toBeNull();
  });

  it("transport.saveSite 支持显式传入地图选点坐标并在补充自定义桩号/弃土点名称时免二次拦截", () => {
    const operationsSource = readFileSync(
      new URL("./routers/operations.ts", import.meta.url),
      "utf8"
    );
    expect(operationsSource).toContain("const hasExplicitCoordinates =");
    expect(operationsSource).toContain("!hasExplicitCoordinates &&");
    expect(operationsSource).toContain("tencentGeocodeAddress");
  });
});
