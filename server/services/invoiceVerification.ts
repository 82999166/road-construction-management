import { TRPCError } from "@trpc/server";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import {
  auditLogs,
  financialInvoiceOriginals,
  systemSettings,
} from "../../drizzle/schema";
import { getDb } from "../db";
import { decryptSecret } from "./secretVault";

/** 发票自动核验配置键；密钥只保存密文，任何接口都不返回明文。 */
export const INVOICE_VERIFICATION_SETTING_KEYS = {
  provider: "INVOICE_VERIFICATION_PROVIDER",
  enabled: "INVOICE_VERIFICATION_ENABLED",
  aliyunAccessKeyId: "INVOICE_VERIFICATION_ALIYUN_ACCESS_KEY_ID",
  aliyunAccessKeySecret: "INVOICE_VERIFICATION_ALIYUN_ACCESS_KEY_SECRET",
  tencentSecretId: "INVOICE_VERIFICATION_TENCENT_SECRET_ID",
  tencentSecretKey: "INVOICE_VERIFICATION_TENCENT_SECRET_KEY",
  tencentRegion: "INVOICE_VERIFICATION_TENCENT_REGION",
} as const;

export const INVOICE_VERIFICATION_PROVIDERS = ["aliyun", "tencent"] as const;
export type InvoiceVerificationProvider =
  (typeof INVOICE_VERIFICATION_PROVIDERS)[number];

export type InvoiceVerificationConfiguration =
  | {
      provider: "aliyun";
      enabled: boolean;
      accessKeyId: string;
      accessKeySecret: string;
    }
  | {
      provider: "tencent";
      enabled: boolean;
      secretId: string;
      secretKey: string;
      region: string;
    };

export type InvoiceVerificationTarget = {
  invoiceNo: string;
  invoiceCode?: string | null;
  invoiceType: "vat_special" | "vat_normal" | "electronic" | "receipt" | "other";
  totalAmount: number;
  totalTaxAmount: number;
  /** 开票日期，YYYY-MM-DD */
  issuedAt: string;
  verifyCode?: string | null;
};

export type InvoiceVerificationOutcomeStatus =
  | "verified"
  | "mismatch"
  | "not_found"
  | "void"
  | "red_flushed"
  | "rate_limited"
  | "unsupported"
  | "pending"
  | "error";

export type InvoiceVerificationOutcome = {
  status: InvoiceVerificationOutcomeStatus;
  provider: InvoiceVerificationProvider;
  code: string;
  message: string;
  reference: string;
  retryable: boolean;
};

export type NormalizedInvoiceVerificationInput = {
  isDigital: boolean;
  invoiceNo: string;
  invoiceCode: string | null;
  invoiceDate: string;
  /** 发票金额：数电票为价税合计，传统专票为不含税金额，传统普票不传。 */
  amount: string | null;
  verifyCode: string | null;
  missingVerifyCode: boolean;
};

const ALIYUN_OCR_ENDPOINT = "https://ocr-api.cn-hangzhou.aliyuncs.com";
const ALIYUN_OCR_ACTION = "VerifyVATInvoice";
const ALIYUN_OCR_VERSION = "2021-07-07";
const TENCENT_OCR_ENDPOINT = "https://ocr.tencentcloudapi.com";
const TENCENT_OCR_ACTION = "VatInvoiceVerifyNew";
const TENCENT_OCR_VERSION = "2018-11-19";
const TENCENT_OCR_SERVICE = "ocr";
const DEFAULT_TENCENT_REGION = "ap-guangzhou";
const REQUEST_TIMEOUT_MS = 12_000;

const roundMoney = (value: number) =>
  Math.round((Number(value) + Number.EPSILON) * 100) / 100;

const sha256Hex = (value: string) =>
  createHash("sha256").update(value, "utf8").digest("hex");

const hmacSha256 = (key: string | Buffer, value: string) =>
  createHmac("sha256", key).update(value, "utf8").digest();

const hmacSha256Hex = (key: string | Buffer, value: string) =>
  hmacSha256(key, value).toString("hex");

/** RFC3986 编码：阿里云 V3 签名要求除 -_.~ 外的字符全部百分号编码。 */
function percentEncode(value: string): string {
  return encodeURIComponent(value)
    .replace(/[!'()*]/g, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
    .replace(/%7E/g, "~");
}

export function normalizeInvoiceVerificationProvider(
  value: string | null | undefined
): InvoiceVerificationProvider {
  return value === "tencent" ? "tencent" : "aliyun";
}

export function normalizeTencentRegion(value: string | null | undefined): string {
  const region = (value ?? "").trim().toLowerCase();
  if (!region) return DEFAULT_TENCENT_REGION;
  if (!/^[a-z0-9-]{2,32}$/.test(region))
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "腾讯云 Region 仅支持小写字母、数字和连字符",
    });
  return region;
}

const providerLabel = (provider: InvoiceVerificationProvider) =>
  provider === "aliyun" ? "阿里云 OCR" : "腾讯云 OCR";

function buildOutcome(
  provider: InvoiceVerificationProvider,
  status: InvoiceVerificationOutcomeStatus,
  code: string,
  message: string,
  retryable = false
): InvoiceVerificationOutcome {
  const normalizedMessage = message.trim().slice(0, 120) || "查验未完成";
  return {
    status,
    provider,
    code,
    message: normalizedMessage,
    retryable,
    reference: `${providerLabel(provider)}[${code}] ${normalizedMessage}`.slice(
      0,
      200
    ),
  };
}

/** 按票种整理查验要素：数电票 20 位号码 + 价税合计；传统专票不含税；传统普票需校验码后 6 位。 */
export function normalizeInvoiceVerificationInput(
  target: InvoiceVerificationTarget
): NormalizedInvoiceVerificationInput {
  const invoiceNo = target.invoiceNo.trim();
  const invoiceCode = target.invoiceCode?.trim() || null;
  const isDigital = invoiceNo.length >= 20;
  const totalAmount = roundMoney(target.totalAmount);
  const netAmount = roundMoney(
    Math.max(0, totalAmount - roundMoney(target.totalTaxAmount))
  );
  const rawVerifyCode = (target.verifyCode ?? "").trim();
  const verifyCode =
    rawVerifyCode.length > 6 ? rawVerifyCode.slice(-6) : rawVerifyCode;
  let amount: string | null = null;
  if (isDigital) amount = totalAmount.toFixed(2);
  else if (target.invoiceType === "vat_special")
    amount = netAmount.toFixed(2);
  const requiresVerifyCode = !isDigital && target.invoiceType === "vat_normal";
  const missingVerifyCode =
    requiresVerifyCode && !/^[0-9A-Za-z]{6}$/.test(verifyCode);
  return {
    isDigital,
    invoiceNo,
    invoiceCode,
    invoiceDate: target.issuedAt.trim(),
    amount,
    verifyCode: verifyCode || null,
    missingVerifyCode,
  };
}

type AliyunVerifyParams = Record<string, string>;

export function buildAliyunVerifyParams(
  normalized: NormalizedInvoiceVerificationInput
): AliyunVerifyParams {
  const params: AliyunVerifyParams = {
    InvoiceNo: normalized.invoiceNo,
    InvoiceDate: normalized.invoiceDate.replace(/-/g, ""),
  };
  if (normalized.invoiceCode) params.InvoiceCode = normalized.invoiceCode;
  if (normalized.amount) params.InvoiceSum = normalized.amount;
  if (!normalized.isDigital && normalized.verifyCode)
    params.VerifyCode = normalized.verifyCode;
  return params;
}

export function buildTencentVerifyParams(
  normalized: NormalizedInvoiceVerificationInput
): Record<string, unknown> {
  const params: Record<string, unknown> = {
    InvoiceNo: normalized.invoiceNo,
    InvoiceDate: normalized.invoiceDate,
    EnableTodayInvoice: true,
  };
  if (normalized.invoiceCode) params.InvoiceCode = normalized.invoiceCode;
  if (normalized.amount) params.Amount = normalized.amount;
  if (!normalized.isDigital && normalized.verifyCode)
    params.CheckCode = normalized.verifyCode;
  return params;
}

/** 阿里云 ACS3-HMAC-SHA256 签名；参数位于 query，空请求体。 */
export function buildAliyunVerifyRequest(
  config: Extract<InvoiceVerificationConfiguration, { provider: "aliyun" }>,
  params: AliyunVerifyParams,
  options: { now?: Date; nonce?: string } = {}
) {
  const query = Object.keys(params)
    .sort()
    .map(key => `${percentEncode(key)}=${percentEncode(params[key] ?? "")}`)
    .join("&");
  const payloadHash = sha256Hex("");
  const headers: Record<string, string> = {
    host: new URL(ALIYUN_OCR_ENDPOINT).host,
    "x-acs-action": ALIYUN_OCR_ACTION,
    "x-acs-version": ALIYUN_OCR_VERSION,
    "x-acs-date": (options.now ?? new Date())
      .toISOString()
      .replace(/\.\d{3}Z$/, "Z"),
    "x-acs-signature-nonce": options.nonce ?? randomUUID(),
    "x-acs-content-sha256": payloadHash,
  };
  const sortedHeaderKeys = Object.keys(headers).sort();
  const canonicalHeaders = sortedHeaderKeys
    .map(key => `${key}:${headers[key]}\n`)
    .join("");
  const signedHeaders = sortedHeaderKeys.join(";");
  const canonicalRequest = [
    "POST",
    "/",
    query,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");
  const stringToSign = `ACS3-HMAC-SHA256\n${sha256Hex(canonicalRequest)}`;
  const signature = hmacSha256Hex(config.accessKeySecret, stringToSign);
  return {
    url: `${ALIYUN_OCR_ENDPOINT}/?${query}`,
    headers: {
      ...headers,
      Accept: "application/json",
      Authorization: `ACS3-HMAC-SHA256 Credential=${config.accessKeyId},SignedHeaders=${signedHeaders},Signature=${signature}`,
    },
    params,
  };
}

/** 腾讯云 TC3-HMAC-SHA256 签名；JSON 请求体。 */
export function buildTencentVerifyRequest(
  config: Extract<InvoiceVerificationConfiguration, { provider: "tencent" }>,
  params: Record<string, unknown>,
  options: { now?: Date } = {}
) {
  const timestamp = Math.floor((options.now ?? new Date()).getTime() / 1000);
  const date = new Date(timestamp * 1000).toISOString().slice(0, 10);
  const host = new URL(TENCENT_OCR_ENDPOINT).host;
  const contentType = "application/json; charset=utf-8";
  const payload = JSON.stringify(params);
  const canonicalRequest = [
    "POST",
    "/",
    "",
    `content-type:${contentType}\nhost:${host}\n`,
    "content-type;host",
    sha256Hex(payload),
  ].join("\n");
  const credentialScope = `${date}/${TENCENT_OCR_SERVICE}/tc3_request`;
  const stringToSign = `TC3-HMAC-SHA256\n${timestamp}\n${credentialScope}\n${sha256Hex(
    canonicalRequest
  )}`;
  const secretDate = hmacSha256(`TC3${config.secretKey}`, date);
  const secretService = hmacSha256(secretDate, TENCENT_OCR_SERVICE);
  const secretSigning = hmacSha256(secretService, "tc3_request");
  const signature = hmacSha256Hex(secretSigning, stringToSign);
  return {
    url: `${TENCENT_OCR_ENDPOINT}/`,
    body: payload,
    headers: {
      Authorization: `TC3-HMAC-SHA256 Credential=${config.secretId}/${credentialScope}, SignedHeaders=content-type;host, Signature=${signature}`,
      "Content-Type": contentType,
      "X-TC-Action": TENCENT_OCR_ACTION,
      "X-TC-Version": TENCENT_OCR_VERSION,
      "X-TC-Timestamp": String(timestamp),
      "X-TC-Region": config.region,
    } as Record<string, string>,
  };
}

type JsonRecord = Record<string, unknown>;

const asRecord = (value: unknown): JsonRecord | null =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonRecord)
    : null;

const asText = (value: unknown) =>
  typeof value === "string"
    ? value
    : typeof value === "number"
      ? String(value)
      : "";

function parseAliyunPayload(payload: unknown): {
  code: string;
  msg: string;
  data: JsonRecord | null;
  httpErrorCode: string;
  httpErrorMessage: string;
} {
  const record = asRecord(payload) ?? {};
  const httpErrorCode = asText(record.Code);
  const httpErrorMessage = asText(record.Message);
  const rawData = record.Data;
  let data: JsonRecord | null = null;
  if (typeof rawData === "string") {
    try {
      data = asRecord(JSON.parse(rawData));
    } catch {
      data = null;
    }
  } else {
    data = asRecord(rawData);
  }
  const inner = asRecord(data?.data);
  return {
    code: asText(data?.code),
    msg: asText(data?.msg),
    data: inner,
    httpErrorCode,
    httpErrorMessage,
  };
}

const ALIYUN_RATE_LIMIT_CODES = new Set([
  "002",
  "104",
  "121001",
  "131003",
  "131005",
  "152000",
]);
const ALIYUN_UNSUPPORTED_CODES = new Set([
  "10017",
  "108",
  "10016",
  "114",
  "10018",
  "111000",
  "109",
  "110",
  "111",
  "112",
  "113",
  "1010",
  "1011",
  "10015",
  "111001",
]);
const ALIYUN_RETRYABLE_CODES = new Set([
  "10014",
  "1021",
  "106",
  "101000",
  "121000",
  "121002",
  "171000",
]);

function mapAliyunVerified(
  provider: InvoiceVerificationProvider,
  code: string,
  msg: string,
  data: JsonRecord,
  registeredTotalAmount: number
): InvoiceVerificationOutcome {
  const invalidMark = asText(data.invalidMark).toUpperCase();
  if (invalidMark === "Y")
    return buildOutcome(provider, "void", code, "发票已作废");
  if (["H", "7", "8"].includes(invalidMark))
    return buildOutcome(
      provider,
      "red_flushed",
      code,
      invalidMark === "7"
        ? "发票已部分冲红"
        : invalidMark === "8"
          ? "发票已全额冲红"
          : "发票已冲红"
    );
  const returnedTotal = Number(asText(data.allValoremTax));
  if (
    Number.isFinite(returnedTotal) &&
    returnedTotal > 0 &&
    Math.abs(roundMoney(returnedTotal) - roundMoney(registeredTotalAmount)) >
      0.01
  )
    return buildOutcome(
      provider,
      "mismatch",
      "AMOUNT_MISMATCH",
      `票面价税合计 ${roundMoney(returnedTotal).toFixed(2)} 与登记金额 ${roundMoney(registeredTotalAmount).toFixed(2)} 不一致`
    );
  return buildOutcome(
    provider,
    "verified",
    code || "001",
    asText(data.cyjgxx) || msg || "查验成功发票一致"
  );
}

/** 映射阿里云 VerifyVATInvoice 返回。 */
export function mapAliyunVerifyPayload(
  payload: unknown,
  httpStatus: number,
  registeredTotalAmount: number
): InvoiceVerificationOutcome {
  const provider: InvoiceVerificationProvider = "aliyun";
  const parsed = parseAliyunPayload(payload);
  if (httpStatus < 200 || httpStatus >= 300) {
    const detail =
      parsed.httpErrorCode || parsed.httpErrorMessage || `HTTP ${httpStatus}`;
    return buildOutcome(
      provider,
      "error",
      parsed.httpErrorCode || `HTTP_${httpStatus}`,
      `请求失败：${detail}`
    );
  }
  if (!parsed.code) {
    return buildOutcome(
      provider,
      "error",
      parsed.httpErrorCode || "EMPTY_RESPONSE",
      parsed.httpErrorMessage || "查验服务未返回有效结果"
    );
  }
  const { code, msg } = parsed;
  if (code === "001" || code === "000000") {
    if (!parsed.data)
      return buildOutcome(provider, "error", code, "查验成功但未返回票面信息");
    return mapAliyunVerified(
      provider,
      code,
      msg,
      parsed.data,
      registeredTotalAmount
    );
  }
  if (code === "006" || code === "1005")
    return buildOutcome(
      provider,
      "mismatch",
      code,
      msg || "发票信息不一致"
    );
  if (code === "009" || code === "000001")
    return buildOutcome(
      provider,
      "not_found",
      code,
      msg || "所查发票不存在"
    );
  if (ALIYUN_RATE_LIMIT_CODES.has(code))
    return buildOutcome(
      provider,
      "rate_limited",
      code,
      msg || "超过该张票当天查验次数，请次日再试",
      true
    );
  if (ALIYUN_UNSUPPORTED_CODES.has(code))
    return buildOutcome(
      provider,
      "unsupported",
      code,
      msg || "发票查验要素不完整或发票不支持查验"
    );
  if (ALIYUN_RETRYABLE_CODES.has(code))
    return buildOutcome(
      provider,
      "pending",
      code,
      msg || "税局数据暂未同步或系统繁忙，请稍后重试",
      true
    );
  return buildOutcome(
    provider,
    "error",
    code,
    msg || "发票核验失败，请检查配置或稍后重试"
  );
}

const TENCENT_AUTH_ERROR_PATTERN = /^(AuthFailure|UnauthorizedOperation)/;
const TENCENT_FATAL_ERROR_CODES = new Set([
  "FailedOperation.UnOpenError",
  "FailedOperation.ArrearsError",
  "ResourceUnavailable.InArrears",
  "ResourceUnavailable.ResourcePackageRunOut",
  "ResourcesSoldOut.ChargeStatusException",
]);

/** 映射腾讯云 VatInvoiceVerifyNew 返回。 */
export function mapTencentVerifyPayload(
  payload: unknown,
  httpStatus: number,
  registeredTotalAmount: number
): InvoiceVerificationOutcome {
  const provider: InvoiceVerificationProvider = "tencent";
  const response = asRecord(asRecord(payload)?.Response);
  if (httpStatus < 200 || httpStatus >= 300) {
    const error = asRecord(response?.Error);
    return buildOutcome(
      provider,
      "error",
      asText(error?.Code) || `HTTP_${httpStatus}`,
      `请求失败：${asText(error?.Message) || `HTTP ${httpStatus}`}`
    );
  }
  const error = asRecord(response?.Error);
  if (error) {
    const code = asText(error.Code) || "UNKNOWN";
    const message = asText(error.Message);
    if (code === "FailedOperation.InvoiceMismatch")
      return buildOutcome(provider, "mismatch", code, message || "发票信息不一致");
    if (code === "ResourceNotFound.NoInvoice")
      return buildOutcome(provider, "not_found", code, message || "发票不存在");
    if (code === "FailedOperation.CountLimitError")
      return buildOutcome(
        provider,
        "rate_limited",
        code,
        message || "今日查验次数达到限制，请次日再试",
        true
      );
    if (code === "ResourceNotFound.NotSupportCurrentInvoiceQuery")
      return buildOutcome(
        provider,
        "pending",
        code,
        message || "当日发票暂未同步至税局，请稍后重试",
        true
      );
    if (
      code === "ResourceUnavailable.TaxNetworkError" ||
      code === "FailedOperation.UnKnowError"
    )
      return buildOutcome(
        provider,
        "pending",
        code,
        message || "税局网络异常，请稍后重试",
        true
      );
    if (
      TENCENT_AUTH_ERROR_PATTERN.test(code) ||
      TENCENT_FATAL_ERROR_CODES.has(code)
    )
      return buildOutcome(
        provider,
        "error",
        code,
        message || "凭证无效、服务未开通或账号欠费"
      );
    if (code.startsWith("InvalidParameterValue") || code === "MissingParameter")
      return buildOutcome(
        provider,
        "unsupported",
        code,
        message || "发票查验要素不完整或格式不正确"
      );
    return buildOutcome(
      provider,
      "error",
      code,
      message || "发票核验失败，请稍后重试"
    );
  }
  const invoice = asRecord(response?.Invoice);
  if (!invoice)
    return buildOutcome(provider, "error", "EMPTY_RESPONSE", "查验服务未返回有效结果");
  if (asText(invoice.IsAbandoned).toUpperCase() === "Y")
    return buildOutcome(provider, "void", "ABANDONED", "发票已作废");
  const redMark = invoice.RedLetterInvoiceMark;
  if (redMark === true || asText(redMark).toLowerCase() === "true" || asText(redMark).toUpperCase() === "Y")
    return buildOutcome(provider, "red_flushed", "RED_LETTER", "发票已红冲");
  const returnedTotal = Number(asText(invoice.AmountWithTax));
  if (
    Number.isFinite(returnedTotal) &&
    returnedTotal > 0 &&
    Math.abs(roundMoney(returnedTotal) - roundMoney(registeredTotalAmount)) >
      0.01
  )
    return buildOutcome(
      provider,
      "mismatch",
      "AMOUNT_MISMATCH",
      `票面价税合计 ${roundMoney(returnedTotal).toFixed(2)} 与登记金额 ${roundMoney(registeredTotalAmount).toFixed(2)} 不一致`
    );
  return buildOutcome(provider, "verified", "VERIFIED", "查验成功发票一致");
}

async function readJsonSafe(response: Response): Promise<unknown> {
  const text = await response.text().catch(() => "");
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function fetchProviderOutcome(
  config: InvoiceVerificationConfiguration,
  target: InvoiceVerificationTarget
): Promise<InvoiceVerificationOutcome> {
  const provider = config.provider;
  const normalized = normalizeInvoiceVerificationInput(target);
  if (!normalized.invoiceNo)
    return buildOutcome(provider, "unsupported", "MISSING_INVOICE_NO", "缺少发票号码");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized.invoiceDate))
    return buildOutcome(
      provider,
      "unsupported",
      "INVALID_INVOICE_DATE",
      "开票日期格式应为 YYYY-MM-DD"
    );
  if (normalized.missingVerifyCode)
    return buildOutcome(
      provider,
      "unsupported",
      "MISSING_VERIFY_CODE",
      "传统增值税普通发票自动核验需填写校验码后 6 位"
    );
  try {
    if (config.provider === "aliyun") {
      const request = buildAliyunVerifyRequest(
        config,
        buildAliyunVerifyParams(normalized)
      );
      const response = await fetch(request.url, {
        method: "POST",
        headers: request.headers,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const payload = await readJsonSafe(response);
      return mapAliyunVerifyPayload(
        payload,
        response.status,
        target.totalAmount
      );
    }
    const request = buildTencentVerifyRequest(
      config,
      buildTencentVerifyParams(normalized)
    );
    const response = await fetch(request.url, {
      method: "POST",
      headers: request.headers,
      body: request.body,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const payload = await readJsonSafe(response);
    return mapTencentVerifyPayload(payload, response.status, target.totalAmount);
  } catch (error) {
    const timedOut =
      error instanceof Error &&
      (error.name === "TimeoutError" || error.name === "AbortError");
    return buildOutcome(
      provider,
      timedOut ? "pending" : "error",
      timedOut ? "TIMEOUT" : "NETWORK_ERROR",
      timedOut
        ? "发票核验服务响应超时，请稍后重试"
        : "无法连接发票核验服务，请检查服务器网络后重试",
      true
    );
  }
}

/** 调用已配置服务商核验单张发票；不读写数据库，供自动核验与连接测试复用。 */
export async function verifyInvoiceTarget(
  config: InvoiceVerificationConfiguration,
  target: InvoiceVerificationTarget
): Promise<InvoiceVerificationOutcome> {
  return fetchProviderOutcome(config, target);
}

/** 仅从已发布配置读取并解密密钥；配置不完整或解密失败时返回 null。 */
export async function getPublishedInvoiceVerificationConfiguration(): Promise<InvoiceVerificationConfiguration | null> {
  const db = await getDb();
  if (!db) return null;
  const rows = await db
    .select()
    .from(systemSettings)
    .where(
      and(
        eq(systemSettings.status, "published"),
        inArray(
          systemSettings.settingKey,
          Object.values(INVOICE_VERIFICATION_SETTING_KEYS)
        )
      )
    );
  const byKey = new Map(rows.map(row => [row.settingKey, row]));
  const enabled =
    byKey.get(INVOICE_VERIFICATION_SETTING_KEYS.enabled)?.valueJson === "true";
  const provider = normalizeInvoiceVerificationProvider(
    byKey.get(INVOICE_VERIFICATION_SETTING_KEYS.provider)?.valueJson
  );
  try {
    if (provider === "aliyun") {
      const accessKeyId = byKey.get(
        INVOICE_VERIFICATION_SETTING_KEYS.aliyunAccessKeyId
      )?.secretEncrypted;
      const accessKeySecret = byKey.get(
        INVOICE_VERIFICATION_SETTING_KEYS.aliyunAccessKeySecret
      )?.secretEncrypted;
      if (!accessKeyId || !accessKeySecret) return null;
      return {
        provider: "aliyun",
        enabled,
        accessKeyId: decryptSecret(accessKeyId),
        accessKeySecret: decryptSecret(accessKeySecret),
      };
    }
    const secretId = byKey.get(
      INVOICE_VERIFICATION_SETTING_KEYS.tencentSecretId
    )?.secretEncrypted;
    const secretKey = byKey.get(
      INVOICE_VERIFICATION_SETTING_KEYS.tencentSecretKey
    )?.secretEncrypted;
    if (!secretId || !secretKey) return null;
    return {
      provider: "tencent",
      enabled,
      secretId: decryptSecret(secretId),
      secretKey: decryptSecret(secretKey),
      region: normalizeTencentRegion(
        byKey.get(INVOICE_VERIFICATION_SETTING_KEYS.tencentRegion)?.valueJson
      ),
    };
  } catch {
    return null;
  }
}

/** 后台配置页视图：只返回非敏感参数与掩码预览，明文和密文均不离开服务端。 */
export async function getInvoiceVerificationConfigurationView() {
  const empty = {
    configured: false,
    enabled: false,
    provider: "aliyun" as InvoiceVerificationProvider,
    aliyunAccessKeyIdConfigured: false,
    aliyunAccessKeySecretConfigured: false,
    aliyunAccessKeyIdPreview: null as string | null,
    aliyunAccessKeySecretPreview: null as string | null,
    tencentSecretIdConfigured: false,
    tencentSecretKeyConfigured: false,
    tencentSecretIdPreview: null as string | null,
    tencentSecretKeyPreview: null as string | null,
    tencentRegion: DEFAULT_TENCENT_REGION,
  };
  const db = await getDb();
  if (!db) return empty;
  const rows = await db
    .select({
      settingKey: systemSettings.settingKey,
      valueJson: systemSettings.valueJson,
      valuePreview: systemSettings.valuePreview,
      secretEncrypted: systemSettings.secretEncrypted,
    })
    .from(systemSettings)
    .where(
      and(
        eq(systemSettings.status, "published"),
        inArray(
          systemSettings.settingKey,
          Object.values(INVOICE_VERIFICATION_SETTING_KEYS)
        )
      )
    );
  const byKey = new Map(rows.map(row => [row.settingKey, row]));
  const provider = normalizeInvoiceVerificationProvider(
    byKey.get(INVOICE_VERIFICATION_SETTING_KEYS.provider)?.valueJson
  );
  const aliyunId = byKey.get(INVOICE_VERIFICATION_SETTING_KEYS.aliyunAccessKeyId);
  const aliyunSecret = byKey.get(
    INVOICE_VERIFICATION_SETTING_KEYS.aliyunAccessKeySecret
  );
  const tencentId = byKey.get(
    INVOICE_VERIFICATION_SETTING_KEYS.tencentSecretId
  );
  const tencentSecret = byKey.get(
    INVOICE_VERIFICATION_SETTING_KEYS.tencentSecretKey
  );
  const tencentRegionRaw =
    byKey.get(INVOICE_VERIFICATION_SETTING_KEYS.tencentRegion)?.valueJson ?? "";
  let tencentRegion = DEFAULT_TENCENT_REGION;
  try {
    tencentRegion = normalizeTencentRegion(tencentRegionRaw);
  } catch {
    tencentRegion = DEFAULT_TENCENT_REGION;
  }
  const configured =
    provider === "aliyun"
      ? Boolean(aliyunId?.secretEncrypted && aliyunSecret?.secretEncrypted)
      : Boolean(tencentId?.secretEncrypted && tencentSecret?.secretEncrypted);
  return {
    configured,
    enabled:
      byKey.get(INVOICE_VERIFICATION_SETTING_KEYS.enabled)?.valueJson ===
      "true",
    provider,
    aliyunAccessKeyIdConfigured: Boolean(aliyunId?.secretEncrypted),
    aliyunAccessKeySecretConfigured: Boolean(aliyunSecret?.secretEncrypted),
    aliyunAccessKeyIdPreview: aliyunId?.valuePreview ?? null,
    aliyunAccessKeySecretPreview: aliyunSecret?.valuePreview ?? null,
    tencentSecretIdConfigured: Boolean(tencentId?.secretEncrypted),
    tencentSecretKeyConfigured: Boolean(tencentSecret?.secretEncrypted),
    tencentSecretIdPreview: tencentId?.valuePreview ?? null,
    tencentSecretKeyPreview: tencentSecret?.valuePreview ?? null,
    tencentRegion,
  };
}

/**
 * 连接与凭证校验：发送缺少业务要素的请求，只触发参数校验，不发起计费查验。
 * 仅当凭证无效、服务未开通或欠费时抛出可读错误。
 */
export async function testInvoiceVerificationConnection(
  config: InvoiceVerificationConfiguration
): Promise<{ success: true; message: string }> {
  try {
    if (config.provider === "aliyun") {
      const request = buildAliyunVerifyRequest(config, {
        InvoiceNo: "00000000",
      });
      const response = await fetch(request.url, {
        method: "POST",
        headers: request.headers,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const payload = await readJsonSafe(response);
      const parsed = parseAliyunPayload(payload);
      if (!response.ok) {
        const detail =
          parsed.httpErrorCode || parsed.httpErrorMessage || `HTTP ${response.status}`;
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `阿里云 OCR 连接失败：${detail}`,
        });
      }
      if (["10020", "131002", "131004", "115"].includes(parsed.code))
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `阿里云 OCR 未开通或凭证无权限：${parsed.msg || parsed.code}`,
        });
      return {
        success: true,
        message: "阿里云 OCR 接口连接与凭证校验通过；本次测试未发起计费查验。",
      };
    }
    const request = buildTencentVerifyRequest(config, {});
    const response = await fetch(request.url, {
      method: "POST",
      headers: request.headers,
      body: request.body,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const payload = await readJsonSafe(response);
    if (!response.ok)
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `腾讯云 OCR 连接失败（HTTP ${response.status}）`,
      });
    const error = asRecord(asRecord(asRecord(payload)?.Response)?.Error);
    const code = asText(error?.Code);
    if (
      code &&
      (TENCENT_AUTH_ERROR_PATTERN.test(code) ||
        TENCENT_FATAL_ERROR_CODES.has(code))
    )
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `腾讯云 OCR 凭证无效、服务未开通或欠费：${code}`,
      });
    return {
      success: true,
      message: "腾讯云 OCR 接口连接与凭证校验通过；本次测试未发起计费查验。",
    };
  } catch (error) {
    if (error instanceof TRPCError) throw error;
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "无法连接发票核验服务，请检查服务器网络后重试",
    });
  }
}

const toIsoDate = (value: unknown) => {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value ?? "").slice(0, 10);
};

const DEFINITIVE_FAILURE_STATUSES: InvoiceVerificationOutcomeStatus[] = [
  "mismatch",
  "not_found",
  "void",
  "red_flushed",
];

/**
 * 对发票原件执行核验并回写结果：
 * 一致 → external_verified；不一致/查无此票/作废/红冲 → failed；
 * 限流、网络异常或要素缺失保持 pending，等待重试或人工核验。
 */
export async function verifyInvoiceOriginalById(
  originalId: number,
  options: { actorUserId?: number; requireEnabled?: boolean } = {}
): Promise<InvoiceVerificationOutcome | null> {
  const db = await getDb();
  if (!db) return null;
  const config = await getPublishedInvoiceVerificationConfiguration();
  if (!config) return null;
  if (options.requireEnabled !== false && !config.enabled) return null;
  const [original] = await db
    .select()
    .from(financialInvoiceOriginals)
    .where(eq(financialInvoiceOriginals.id, originalId))
    .limit(1);
  if (!original) return null;
  if (
    ["manual_verified", "external_verified", "not_required"].includes(
      original.verificationStatus
    )
  )
    return null;
  if (original.invoiceType === "receipt") return null;
  if (["void", "red_flushed"].includes(original.status)) return null;
  const outcome = await verifyInvoiceTarget(config, {
    invoiceNo: original.invoiceNo,
    invoiceCode: original.invoiceCode,
    invoiceType: original.invoiceType,
    totalAmount: Number(original.totalAmount),
    totalTaxAmount: Number(original.totalTaxAmount),
    issuedAt: toIsoDate(original.issuedAt),
    verifyCode: original.verifyCode ?? null,
  });
  const verified = outcome.status === "verified";
  const failed = DEFINITIVE_FAILURE_STATUSES.includes(outcome.status);
  if (verified || failed) {
    await db
      .update(financialInvoiceOriginals)
      .set({
        verificationStatus: verified ? "external_verified" : "failed",
        verificationReference: outcome.reference.slice(0, 200),
        verificationCheckedAt: new Date(),
      })
      .where(
        and(
          eq(financialInvoiceOriginals.id, original.id),
          inArray(financialInvoiceOriginals.verificationStatus, [
            "pending",
            "failed",
          ])
        )
      );
  }
  await db.insert(auditLogs).values({
    userId: options.actorUserId ?? original.createdBy ?? null,
    module: "finance",
    action: options.actorUserId
      ? "verify_invoice_original"
      : "auto_verify_invoice_original",
    targetType: "financial_invoice_original",
    targetId: String(original.id),
    summary: `发票核验（${providerLabel(outcome.provider)}）：${original.invoiceNo} → ${outcome.message}`.slice(
      0,
      500
    ),
  });
  return outcome;
}

/** 登记发票后异步触发自动核验；未配置、开关关闭或网络异常时静默回落人工流程。 */
export function scheduleInvoiceAutoVerification(originalId: number): void {
  if (!Number.isInteger(originalId) || originalId <= 0) return;
  setImmediate(() => {
    void verifyInvoiceOriginalById(originalId).catch(() => undefined);
  });
}
