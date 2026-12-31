import type { Express, Request, Response } from "express";
import { sdk } from "./_core/sdk";
import {
  computeTencentMapSignature,
  getPublishedTencentMapConfiguration,
} from "./services/tencentMapService";

function extractQueryRecord(req: Request): Record<string, string> {
  const record: Record<string, string> = {};
  const url = new URL(req.originalUrl || req.url, "http://127.0.0.1");
  url.searchParams.forEach((value, key) => {
    record[key] = value;
  });
  return record;
}

export function buildTencentMapProxyUpstreamUrl(input: {
  subPath: string;
  query: Record<string, string>;
  apiKey: string;
  secretKey?: string;
}): string | null {
  const normalizedPath = input.subPath.replace(/^\/+/, "");
  const params: Record<string, string> = { ...input.query };
  delete params.key;
  delete params.apikey;

  if (
    normalizedPath === "" ||
    normalizedPath === "/" ||
    normalizedPath === "pingd" ||
    normalizedPath.startsWith("pingd/")
  ) {
    if (!params.appid) params.appid = "jsapi_v3";
    params.key = input.apiKey;
    const usp = new URLSearchParams(params);
    return `https://pr.map.qq.com/pingd?${usp.toString()}`;
  }

  if (normalizedPath === "checkKey" || normalizedPath.startsWith("checkKey/")) {
    params.key = input.apiKey;
    const usp = new URLSearchParams(params);
    return `https://apikey.map.qq.com/mkey/index.php/mkey/check?${usp.toString()}`;
  }

  if (normalizedPath === "oversea" || normalizedPath.startsWith("oversea/")) {
    const rest = normalizedPath.slice("oversea".length);
    const targetPath = rest ? (rest.startsWith("/") ? rest : `/${rest}`) : "";
    params.apikey = input.apiKey;
    const usp = new URLSearchParams(params);
    return `https://overseactrl.map.qq.com${targetPath}?${usp.toString()}`;
  }

  if (normalizedPath === "service" || normalizedPath.startsWith("service/")) {
    const rest = normalizedPath.slice("service".length);
    const wsPath = `/ws${rest.startsWith("/") ? rest : `/${rest}`}`;
    params.key = input.apiKey;
    if (input.secretKey && !params.sig) {
      params.sig = computeTencentMapSignature(wsPath, params, input.secretKey);
    }
    const usp = new URLSearchParams(params);
    return `https://apis.map.qq.com${wsPath}?${usp.toString()}`;
  }

  return null;
}

/**
 * 腾讯地图 GL JS 官方 _TMapSecurityConfig Key 代理转发入口。
 * 前端只访问同源 /_TMapService，API Key 与签名密钥完全保留在服务端。
 */
export function registerTencentMapProxyRoutes(app: Express) {
  app.use("/_TMapService", async (req: Request, res: Response) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.status(405).json({ error: "仅支持读取请求" });
      return;
    }
    try {
      const user = await sdk.authenticateRequest(req);
      if (!user) {
        res.status(401).json({ error: "请先登录后使用地图选点服务" });
        return;
      }
    } catch {
      res.status(401).json({ error: "请先登录后使用地图选点服务" });
      return;
    }

    const config = await getPublishedTencentMapConfiguration();
    if (!config?.apiKey) {
      res.status(503).json({
        error: "系统尚未配置腾讯位置服务密钥，请联系超级管理员在系统设置中配置",
      });
      return;
    }

    const upstreamUrl = buildTencentMapProxyUpstreamUrl({
      subPath: req.path || "",
      query: extractQueryRecord(req),
      apiKey: config.apiKey,
      secretKey: config.secretKey,
    });
    if (!upstreamUrl) {
      res.status(404).json({ error: "不支持的地图代理路径" });
      return;
    }

    try {
      const headers: Record<string, string> = {};
      if (typeof req.headers["user-agent"] === "string") {
        headers["User-Agent"] = req.headers["user-agent"];
      }
      if (typeof req.headers.referer === "string") {
        headers.Referer = req.headers.referer;
      }
      if (typeof req.headers.accept === "string") {
        headers.Accept = req.headers.accept;
      }
      const upstream = await fetch(upstreamUrl, {
        method: req.method,
        headers,
      });
      const contentType = upstream.headers.get("content-type");
      if (contentType) {
        res.setHeader("Content-Type", contentType);
      }
      res.setHeader("Cache-Control", "private, max-age=60");
      const buffer = Buffer.from(await upstream.arrayBuffer());
      res.status(upstream.status).send(buffer);
    } catch {
      res.status(502).json({ error: "地图上游服务暂时不可达，请稍后重试" });
    }
  });
}
