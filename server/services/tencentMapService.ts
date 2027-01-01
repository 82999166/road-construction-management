import { createHash } from "node:crypto";
import { inArray } from "drizzle-orm";
import { systemSettings } from "../../drizzle/schema";
import { getDb } from "../db";
import { decryptSecret, maskSecret } from "./secretVault";

export const TENCENT_MAP_SETTING_KEYS = {
  enabled: "TENCENT_MAP_ENABLED",
  apiKey: "TENCENT_MAP_API_KEY",
  secretKey: "TENCENT_MAP_SECRET_KEY",
} as const;

export type TencentMapConfiguration = {
  enabled: boolean;
  apiKey: string;
  secretKey: string;
};

export type TencentMapConfigurationView = {
  enabled: boolean;
  apiKeyConfigured: boolean;
  apiKeyPreview: string | null;
  secretKeyConfigured: boolean;
  secretKeyPreview: string | null;
  source: "database" | "environment" | "none";
};

export type TencentMapPlaceSuggestion = {
  id: string;
  title: string;
  address: string;
  province: string;
  city: string;
  district: string;
  latitude: number;
  longitude: number;
};

const TENCENT_MAP_API_ORIGIN = "https://apis.map.qq.com";

/**
 * 腾讯位置服务 WebService API 签名算法（SK 模式）：
 * 对请求路径 + "?" + 按参数名升序拼接的未编码原始参数串 + SK 计算 32 位小写 MD5。
 */
export function computeTencentMapSignature(
  requestPath: string,
  params: Record<string, string>,
  secretKey: string
): string {
  const sortedQuery = Object.keys(params)
    .sort()
    .map(key => `${key}=${params[key]}`)
    .join("&");
  return createHash("md5")
    .update(`${requestPath}?${sortedQuery}${secretKey}`, "utf8")
    .digest("hex");
}

function readEnvTencentMapConfig(): TencentMapConfiguration | null {
  const apiKey = (process.env.TENCENT_MAP_KEY ?? "").trim();
  if (!apiKey) return null;
  const secretKey = (process.env.TENCENT_MAP_SECRET_KEY ?? "").trim();
  return {
    enabled: true,
    apiKey,
    secretKey,
  };
}

/** 读取后台发布或环境变量提供的腾讯位置服务配置；明文密钥从不返回给客户端。 */
export async function getPublishedTencentMapConfiguration(): Promise<TencentMapConfiguration | null> {
  try {
    const db = await getDb();
    if (db) {
      const rows = await db
        .select()
        .from(systemSettings)
        .where(
          inArray(systemSettings.settingKey, [
            TENCENT_MAP_SETTING_KEYS.enabled,
            TENCENT_MAP_SETTING_KEYS.apiKey,
            TENCENT_MAP_SETTING_KEYS.secretKey,
          ])
        );
      const byKey = new Map(rows.map(row => [row.settingKey, row]));
      const apiKeyRow = byKey.get(TENCENT_MAP_SETTING_KEYS.apiKey);
      if (apiKeyRow?.secretEncrypted) {
        const enabledValue = byKey.get(TENCENT_MAP_SETTING_KEYS.enabled)?.valueJson;
        const enabled = enabledValue ? enabledValue === "true" : true;
        if (!enabled) return null;
        const apiKey = decryptSecret(apiKeyRow.secretEncrypted).trim();
        const secretKeyCipher = byKey.get(
          TENCENT_MAP_SETTING_KEYS.secretKey
        )?.secretEncrypted;
        const secretKey = secretKeyCipher
          ? decryptSecret(secretKeyCipher).trim()
          : "";
        if (apiKey) {
          return { enabled: true, apiKey, secretKey };
        }
      }
    }
  } catch {
    // 数据库未就绪或测试环境无真实库时平滑回退至环境变量。
  }
  return readEnvTencentMapConfig();
}

export async function getTencentMapConfigurationView(): Promise<TencentMapConfigurationView> {
  const db = await getDb();
  if (db) {
    const rows = await db
      .select()
      .from(systemSettings)
      .where(
        inArray(systemSettings.settingKey, [
          TENCENT_MAP_SETTING_KEYS.enabled,
          TENCENT_MAP_SETTING_KEYS.apiKey,
          TENCENT_MAP_SETTING_KEYS.secretKey,
        ])
      );
    const byKey = new Map(rows.map(row => [row.settingKey, row]));
    const apiKeyRow = byKey.get(TENCENT_MAP_SETTING_KEYS.apiKey);
    const secretKeyRow = byKey.get(TENCENT_MAP_SETTING_KEYS.secretKey);
    if (apiKeyRow?.secretEncrypted) {
      const enabledValue = byKey.get(TENCENT_MAP_SETTING_KEYS.enabled)?.valueJson;
      return {
        enabled: enabledValue ? enabledValue === "true" : true,
        apiKeyConfigured: true,
        apiKeyPreview: apiKeyRow.valuePreview ?? "已配置",
        secretKeyConfigured: Boolean(secretKeyRow?.secretEncrypted),
        secretKeyPreview: secretKeyRow?.secretEncrypted
          ? (secretKeyRow.valuePreview ?? "已配置")
          : null,
        source: "database",
      };
    }
  }
  const envConfig = readEnvTencentMapConfig();
  if (envConfig) {
    return {
      enabled: true,
      apiKeyConfigured: true,
      apiKeyPreview: maskSecret(envConfig.apiKey),
      secretKeyConfigured: Boolean(envConfig.secretKey),
      secretKeyPreview: envConfig.secretKey
        ? maskSecret(envConfig.secretKey)
        : null,
      source: "environment",
    };
  }
  return {
    enabled: false,
    apiKeyConfigured: false,
    apiKeyPreview: null,
    secretKeyConfigured: false,
    secretKeyPreview: null,
    source: "none",
  };
}

type TencentApiEnvelope<T> = {
  status: number;
  message?: string;
  result?: T;
  data?: T;
};

async function callTencentWebService<T>(
  requestPath: string,
  rawParams: Record<string, string>,
  overrideConfig?: TencentMapConfiguration
): Promise<TencentApiEnvelope<T>> {
  const config = overrideConfig ?? (await getPublishedTencentMapConfiguration());
  if (!config?.apiKey) {
    throw new Error("未配置腾讯位置服务 Key");
  }
  const params: Record<string, string> = {
    ...rawParams,
    key: config.apiKey,
  };
  if (config.secretKey) {
    params.sig = computeTencentMapSignature(
      requestPath,
      params,
      config.secretKey
    );
  }
  const searchParams = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    searchParams.append(k, v);
  }
  const response = await fetch(
    `${TENCENT_MAP_API_ORIGIN}${requestPath}?${searchParams.toString()}`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
    }
  );
  if (!response.ok) {
    throw new Error(`腾讯位置服务请求失败（HTTP ${response.status}）`);
  }
  const payload = (await response.json()) as TencentApiEnvelope<T>;
  if (payload.status !== 0) {
    throw new Error(
      payload.message
        ? `腾讯位置服务返回错误（${payload.status}）：${payload.message}`
        : `腾讯位置服务返回状态码 ${payload.status}`
    );
  }
  return payload;
}

type ReverseGeocodePayload = {
  address?: string;
  formatted_addresses?: {
    recommend?: string;
    rough?: string;
    standard_address?: string;
  };
  address_component?: {
    province?: string;
    city?: string;
    district?: string;
    street?: string;
    street_number?: string;
  };
};

function buildReadableChineseAddress(result: ReverseGeocodePayload): string {
  const standard = (
    result.formatted_addresses?.standard_address ||
    result.address ||
    ""
  ).trim();
  const recommend = (result.formatted_addresses?.recommend || "").trim();
  const comp = result.address_component;
  const regionPrefix = [comp?.province, comp?.city, comp?.district]
    .filter((part, idx, arr) => Boolean(part) && arr.indexOf(part) === idx)
    .join("");
  if (standard && recommend && !standard.includes(recommend)) {
    return recommend.startsWith(regionPrefix)
      ? recommend
      : `${regionPrefix || standard}${recommend}`;
  }
  return standard || recommend;
}

/** 逆地理编码：根据 GCJ-02 坐标反查中文详细地址。 */
export async function tencentReverseGeocode(
  latitude: number,
  longitude: number
): Promise<{ address: string }> {
  const payload = await callTencentWebService<ReverseGeocodePayload>(
    "/ws/geocoder/v1/",
    {
      location: `${latitude},${longitude}`,
      get_poi: "0",
    }
  );
  const address = payload.result
    ? buildReadableChineseAddress(payload.result)
    : "";
  if (!address) {
    throw new Error("未解析出有效中文地址");
  }
  return { address };
}

type GeocodePayload = {
  title?: string;
  location?: { lat: number; lng: number };
  address_components?: {
    province?: string;
    city?: string;
    district?: string;
    street?: string;
    street_number?: string;
  };
};

/** 地理编码：根据中文详细地址解析坐标与规范化省市区前缀。 */
export async function tencentGeocodeAddress(address: string): Promise<{
  address: string;
  latitude: number;
  longitude: number;
}> {
  const trimmed = address.trim();
  const payload = await callTencentWebService<GeocodePayload>(
    "/ws/geocoder/v1/",
    { address: trimmed }
  );
  const loc = payload.result?.location;
  if (
    !loc ||
    typeof loc.lat !== "number" ||
    !Number.isFinite(loc.lat) ||
    typeof loc.lng !== "number" ||
    !Number.isFinite(loc.lng)
  ) {
    throw new Error("未能定位该中文详细地址");
  }
  return {
    address: trimmed,
    latitude: loc.lat,
    longitude: loc.lng,
  };
}

type SuggestionRawItem = {
  id?: string;
  title?: string;
  address?: string;
  province?: string;
  city?: string;
  district?: string;
  location?: { lat?: number; lng?: number };
};

/** 关键词输入提示搜索：供装土点/卸土点选点与输入联想使用。 */
export async function tencentSearchPlaceSuggestions(
  keyword: string,
  region?: string
): Promise<TencentMapPlaceSuggestion[]> {
  const trimmed = keyword.trim();
  if (!trimmed) return [];
  const params: Record<string, string> = {
    keyword: trimmed,
    region_fix: "0",
    page_size: "10",
  };
  if (region?.trim()) {
    params.region = region.trim();
  }
  const payload = await callTencentWebService<SuggestionRawItem[]>(
    "/ws/place/v1/suggestion",
    params
  );
  const items = Array.isArray(payload.data) ? payload.data : [];
  return items
    .filter(
      item =>
        item?.location &&
        typeof item.location.lat === "number" &&
        Number.isFinite(item.location.lat) &&
        typeof item.location.lng === "number" &&
        Number.isFinite(item.location.lng)
    )
    .map((item, idx) => {
      const province = (item.province ?? "").trim();
      const city = (item.city ?? "").trim();
      const district = (item.district ?? "").trim();
      const title = (item.title ?? "").trim();
      const rawAddress = (item.address ?? "").trim();
      const regionPrefix = [province, city, district]
        .filter((part, i, arr) => Boolean(part) && arr.indexOf(part) === i)
        .join("");
      const base = rawAddress.startsWith(province || city)
        ? rawAddress
        : `${regionPrefix}${rawAddress}`;
      const fullAddress =
        title && !base.includes(title) ? `${base}${title}` : base || title;
      return {
        id: item.id || `${idx}-${item.location!.lat}-${item.location!.lng}`,
        title: title || fullAddress,
        address: fullAddress,
        province,
        city,
        district,
        latitude: item.location!.lat!,
        longitude: item.location!.lng!,
      };
    });
}

/** 校验管理员配置的腾讯位置服务 Key 与签名（SK）是否联通可用。 */
export async function testTencentMapConnection(
  config: TencentMapConfiguration
): Promise<{ message: string }> {
  await callTencentWebService<GeocodePayload>(
    "/ws/geocoder/v1/",
    { address: "江西省南昌市红谷滩区世贸路" },
    config
  );
  return {
    message:
      "腾讯位置服务 WebService 接口校验通过，地图选点与中文地址解析可正常使用。",
  };
}

type DistanceMatrixPayload = {
  rows?: Array<{
    elements?: Array<{
      distance?: number;
      duration?: number;
      status?: number;
    }>;
  }>;
};

/**
 * 测算装土点与卸土点之间的驾车路线距离，统一返回公里（保留 3 位小数）。
 * 若未配置腾讯位置服务或路线规划暂不可用则返回 null，由调用方回退直线参考距离。
 */
export async function tencentEstimateDrivingDistanceKm(
  fromLatitude: number,
  fromLongitude: number,
  toLatitude: number,
  toLongitude: number
): Promise<number | null> {
  try {
    const payload = await callTencentWebService<DistanceMatrixPayload>(
      "/ws/distance/v1/matrix",
      {
        mode: "driving",
        from: `${fromLatitude},${fromLongitude}`,
        to: `${toLatitude},${toLongitude}`,
      }
    );
    const meters = payload.result?.rows?.[0]?.elements?.[0]?.distance;
    if (typeof meters !== "number" || !Number.isFinite(meters) || meters <= 0) {
      return null;
    }
    return Math.round(meters) / 1000;
  } catch {
    return null;
  }
}
