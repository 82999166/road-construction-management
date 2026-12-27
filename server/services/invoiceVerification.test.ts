import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildAliyunVerifyParams,
  buildAliyunVerifyRequest,
  buildTencentVerifyParams,
  buildTencentVerifyRequest,
  mapAliyunVerifyPayload,
  mapTencentVerifyPayload,
  normalizeInvoiceVerificationInput,
  normalizeTencentRegion,
  testInvoiceVerificationConnection,
  verifyInvoiceTarget,
  type InvoiceVerificationConfiguration,
  type InvoiceVerificationTarget,
} from "./invoiceVerification";

const aliyunConfig: InvoiceVerificationConfiguration = {
  provider: "aliyun",
  enabled: true,
  accessKeyId: "test-ak-id",
  accessKeySecret: "test-ak-secret",
};
const tencentConfig: InvoiceVerificationConfiguration = {
  provider: "tencent",
  enabled: true,
  secretId: "test-secret-id",
  secretKey: "test-secret-key",
  region: "ap-guangzhou",
};

const digitalTarget: InvoiceVerificationTarget = {
  invoiceNo: "26112000000123456789",
  invoiceCode: null,
  invoiceType: "vat_special",
  totalAmount: 106,
  totalTaxAmount: 6,
  issuedAt: "2026-12-20",
  verifyCode: null,
};
const paperSpecialTarget: InvoiceVerificationTarget = {
  invoiceNo: "12345678",
  invoiceCode: "044032100311",
  invoiceType: "vat_special",
  totalAmount: 106,
  totalTaxAmount: 6,
  issuedAt: "2026-12-20",
};
const paperNormalTarget: InvoiceVerificationTarget = {
  invoiceNo: "87654321",
  invoiceCode: "044032100311",
  invoiceType: "vat_normal",
  totalAmount: 103,
  totalTaxAmount: 3,
  issuedAt: "2026-12-20",
  verifyCode: "12345678901234567890",
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("发票核验要素规范化", () => {
  it("数电票按 20 位号码识别，传价税合计且不需要校验码", () => {
    const normalized = normalizeInvoiceVerificationInput(digitalTarget);
    expect(normalized).toMatchObject({
      isDigital: true,
      invoiceNo: "26112000000123456789",
      invoiceCode: null,
      amount: "106.00",
      missingVerifyCode: false,
    });
    expect(buildAliyunVerifyParams(normalized)).toEqual({
      InvoiceNo: "26112000000123456789",
      InvoiceDate: "20261220",
      InvoiceSum: "106.00",
    });
    expect(buildTencentVerifyParams(normalized)).toEqual({
      InvoiceNo: "26112000000123456789",
      InvoiceDate: "2026-12-20",
      EnableTodayInvoice: true,
      Amount: "106.00",
    });
  });

  it("传统专票传不含税金额与发票代码，不要求校验码", () => {
    const normalized = normalizeInvoiceVerificationInput(paperSpecialTarget);
    expect(normalized).toMatchObject({
      isDigital: false,
      amount: "100.00",
      missingVerifyCode: false,
    });
    expect(buildAliyunVerifyParams(normalized)).toEqual({
      InvoiceNo: "12345678",
      InvoiceDate: "20261220",
      InvoiceCode: "044032100311",
      InvoiceSum: "100.00",
    });
    expect(buildTencentVerifyParams(normalized)).toEqual({
      InvoiceNo: "12345678",
      InvoiceDate: "2026-12-20",
      EnableTodayInvoice: true,
      InvoiceCode: "044032100311",
      Amount: "100.00",
    });
  });

  it("传统普票取校验码后 6 位；缺失时标记为待补录", () => {
    const normalized = normalizeInvoiceVerificationInput(paperNormalTarget);
    expect(normalized).toMatchObject({
      isDigital: false,
      amount: null,
      verifyCode: "567890",
      missingVerifyCode: false,
    });
    expect(buildAliyunVerifyParams(normalized)).toEqual({
      InvoiceNo: "87654321",
      InvoiceDate: "20261220",
      InvoiceCode: "044032100311",
      VerifyCode: "567890",
    });
    expect(buildTencentVerifyParams(normalized)).toEqual({
      InvoiceNo: "87654321",
      InvoiceDate: "2026-12-20",
      EnableTodayInvoice: true,
      InvoiceCode: "044032100311",
      CheckCode: "567890",
    });
    const missing = normalizeInvoiceVerificationInput({
      ...paperNormalTarget,
      verifyCode: null,
    });
    expect(missing.missingVerifyCode).toBe(true);
  });

  it("腾讯云 Region 缺省为 ap-guangzhou，拒绝非法字符", () => {
    expect(normalizeTencentRegion("")).toBe("ap-guangzhou");
    expect(normalizeTencentRegion(" AP-SHANGHAI ")).toBe("ap-shanghai");
    expect(() => normalizeTencentRegion("gz/../x")).toThrow("Region");
  });
});

describe("阿里云 / 腾讯云签名请求构造", () => {
  it("阿里云使用 ACS3-HMAC-SHA256、排序 query 与必选 x-acs 头", () => {
    const request = buildAliyunVerifyRequest(
      aliyunConfig,
      buildAliyunVerifyParams(normalizeInvoiceVerificationInput(digitalTarget)),
      { now: new Date("2026-12-27T00:00:00Z"), nonce: "fixed-nonce" }
    );
    expect(request.url).toBe(
      "https://ocr-api.cn-hangzhou.aliyuncs.com/?InvoiceDate=20261220&InvoiceNo=26112000000123456789&InvoiceSum=106.00"
    );
    expect(request.headers["x-acs-action"]).toBe("VerifyVATInvoice");
    expect(request.headers["x-acs-version"]).toBe("2021-07-07");
    expect(request.headers["x-acs-date"]).toBe("2026-12-27T00:00:00Z");
    expect(request.headers["x-acs-signature-nonce"]).toBe("fixed-nonce");
    expect(request.headers["x-acs-content-sha256"]).toHaveLength(64);
    expect(request.headers.Authorization).toMatch(
      /^ACS3-HMAC-SHA256 Credential=test-ak-id,SignedHeaders=host;x-acs-action;x-acs-content-sha256;x-acs-date;x-acs-signature-nonce;x-acs-version,Signature=[0-9a-f]{64}$/
    );
  });

  it("腾讯云使用 TC3-HMAC-SHA256、JSON 请求体与 X-TC 头", () => {
    const request = buildTencentVerifyRequest(
      tencentConfig,
      buildTencentVerifyParams(normalizeInvoiceVerificationInput(digitalTarget)),
      { now: new Date("2026-12-27T00:00:00Z") }
    );
    expect(request.url).toBe("https://ocr.tencentcloudapi.com/");
    expect(request.headers["X-TC-Action"]).toBe("VatInvoiceVerifyNew");
    expect(request.headers["X-TC-Version"]).toBe("2018-11-19");
    expect(request.headers["X-TC-Timestamp"]).toBe("1798329600");
    expect(request.headers["X-TC-Region"]).toBe("ap-guangzhou");
    expect(request.headers.Authorization).toMatch(
      /^TC3-HMAC-SHA256 Credential=test-secret-id\/2026-12-27\/ocr\/tc3_request, SignedHeaders=content-type;host, Signature=[0-9a-f]{64}$/
    );
    expect(JSON.parse(request.body)).toEqual({
      InvoiceNo: "26112000000123456789",
      InvoiceDate: "2026-12-20",
      EnableTodayInvoice: true,
      Amount: "106.00",
    });
  });
});

describe("发票核验结果映射", () => {
  const aliyunPayload = (code: string, data: Record<string, unknown> | null, msg = "成功") => ({
    RequestId: "req-1",
    Data: JSON.stringify({ code, msg, data }),
  });

  it("阿里云：一致、作废、红冲、金额不一致、查无此票、限流与要素错误", () => {
    expect(
      mapAliyunVerifyPayload(
        aliyunPayload("001", {
          invalidMark: "N",
          cyjgxx: "查验成功发票一致",
          allValoremTax: "106.00",
        }),
        200,
        106
      )
    ).toMatchObject({ status: "verified", code: "001", reference: "阿里云 OCR[001] 查验成功发票一致" });
    expect(
      mapAliyunVerifyPayload(aliyunPayload("001", { invalidMark: "Y" }), 200, 106)
    ).toMatchObject({ status: "void" });
    expect(
      mapAliyunVerifyPayload(aliyunPayload("001", { invalidMark: "H" }), 200, 106)
    ).toMatchObject({ status: "red_flushed" });
    expect(
      mapAliyunVerifyPayload(aliyunPayload("001", { invalidMark: "7" }), 200, 106)
    ).toMatchObject({ status: "red_flushed" });
    expect(
      mapAliyunVerifyPayload(
        aliyunPayload("001", { invalidMark: "N", allValoremTax: "100.00" }),
        200,
        106
      )
    ).toMatchObject({ status: "mismatch", code: "AMOUNT_MISMATCH" });
    expect(
      mapAliyunVerifyPayload(aliyunPayload("006", null, "发票信息不一致"), 200, 106)
    ).toMatchObject({ status: "mismatch" });
    expect(
      mapAliyunVerifyPayload(aliyunPayload("009", null, "所查发票不存在"), 200, 106)
    ).toMatchObject({ status: "not_found" });
    expect(
      mapAliyunVerifyPayload(aliyunPayload("002", null, "超过该张票当天查验次数"), 200, 106)
    ).toMatchObject({ status: "rate_limited", retryable: true });
    expect(
      mapAliyunVerifyPayload(aliyunPayload("10017", null, "超过五年的不能查验"), 200, 106)
    ).toMatchObject({ status: "unsupported" });
    expect(
      mapAliyunVerifyPayload(aliyunPayload("10014", null, "日期当天不能查验"), 200, 106)
    ).toMatchObject({ status: "pending", retryable: true });
    expect(
      mapAliyunVerifyPayload(
        { Code: "InvalidAccessKeyId.NotFound", Message: "Specified access key is not found." },
        403,
        106
      )
    ).toMatchObject({ status: "error", code: "InvalidAccessKeyId.NotFound" });
  });

  it("腾讯云：一致、作废、红冲、金额不一致与错误码映射", () => {
    const response = (body: Record<string, unknown>, status = 200) =>
      mapTencentVerifyPayload({ Response: body }, status, 106);
    expect(
      response({
        Invoice: {
          IsAbandoned: "N",
          RedLetterInvoiceMark: false,
          AmountWithTax: "106.00",
        },
        RequestId: "req-1",
      })
    ).toMatchObject({ status: "verified", code: "VERIFIED" });
    expect(
      response({ Invoice: { IsAbandoned: "Y", AmountWithTax: "106.00" } })
    ).toMatchObject({ status: "void" });
    expect(
      response({
        Invoice: { IsAbandoned: "N", RedLetterInvoiceMark: true, AmountWithTax: "106.00" },
      })
    ).toMatchObject({ status: "red_flushed" });
    expect(
      response({
        Invoice: { IsAbandoned: "N", RedLetterInvoiceMark: false, AmountWithTax: "99.00" },
      })
    ).toMatchObject({ status: "mismatch", code: "AMOUNT_MISMATCH" });
    expect(
      response({ Error: { Code: "FailedOperation.InvoiceMismatch", Message: "不一致" } })
    ).toMatchObject({ status: "mismatch" });
    expect(
      response({ Error: { Code: "ResourceNotFound.NoInvoice", Message: "不存在" } })
    ).toMatchObject({ status: "not_found" });
    expect(
      response({ Error: { Code: "FailedOperation.CountLimitError", Message: "次数限制" } })
    ).toMatchObject({ status: "rate_limited" });
    expect(
      response({ Error: { Code: "ResourceNotFound.NotSupportCurrentInvoiceQuery", Message: "当天" } })
    ).toMatchObject({ status: "pending" });
    expect(
      response({ Error: { Code: "AuthFailure.SignatureFailure", Message: "签名错误" } })
    ).toMatchObject({ status: "error" });
    expect(
      response({ Error: { Code: "InvalidParameterValue.PriceOrVerificationParameterValueLimit", Message: "金额错误" } })
    ).toMatchObject({ status: "unsupported" });
  });
});

describe("核验调用与连接测试", () => {
  it("传统普票缺少校验码时不发起网络请求", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const outcome = await verifyInvoiceTarget(aliyunConfig, {
      ...paperNormalTarget,
      verifyCode: null,
    });
    expect(outcome).toMatchObject({
      status: "unsupported",
      code: "MISSING_VERIFY_CODE",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("阿里云核验按开关配置返回一致结果", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          RequestId: "req-1",
          Data: JSON.stringify({
            code: "001",
            msg: "成功",
            data: {
              invalidMark: "N",
              cyjgxx: "查验成功发票一致",
              allValoremTax: "106.00",
            },
          }),
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetchMock);
    const outcome = await verifyInvoiceTarget(aliyunConfig, digitalTarget);
    expect(outcome.status).toBe("verified");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("InvoiceNo=26112000000123456789");
    expect((init.headers as Record<string, string>).Authorization).toMatch(/^ACS3-HMAC-SHA256 /);
  });

  it("腾讯云核验按开关配置返回一致结果", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          Response: {
            Invoice: {
              IsAbandoned: "N",
              RedLetterInvoiceMark: false,
              AmountWithTax: "106.00",
            },
            RequestId: "req-1",
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetchMock);
    const outcome = await verifyInvoiceTarget(tencentConfig, digitalTarget);
    expect(outcome.status).toBe("verified");
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>)["X-TC-Action"]).toBe(
      "VatInvoiceVerifyNew"
    );
    expect(JSON.parse(String(init.body))).toMatchObject({
      InvoiceNo: "26112000000123456789",
      InvoiceDate: "2026-12-20",
      Amount: "106.00",
    });
  });

  it("网络异常回落为可重试错误，不抛出密钥或请求地址", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("connect ECONNRESET test-ak-secret");
      })
    );
    const outcome = await verifyInvoiceTarget(aliyunConfig, digitalTarget);
    expect(outcome).toMatchObject({ status: "error", code: "NETWORK_ERROR" });
    expect(outcome.reference).not.toContain("test-ak-secret");
  });

  it("连接测试用缺参请求校验凭证，不触发计费查验；凭证错误时给出可读错误", async () => {
    const aliyunFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          RequestId: "req-1",
          Data: JSON.stringify({ code: "108", msg: "参数不为空", data: null }),
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", aliyunFetch);
    await expect(testInvoiceVerificationConnection(aliyunConfig)).resolves.toMatchObject({
      success: true,
    });
    const [url] = aliyunFetch.mock.calls[0] as unknown as [string];
    expect(url).toContain("InvoiceNo=00000000");
    expect(url).not.toContain("InvoiceSum");
    expect(url).not.toContain("VerifyCode");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({ Code: "InvalidAccessKeyId.NotFound", Message: "not found" }),
          { status: 403, headers: { "content-type": "application/json" } }
        )
      )
    );
    await expect(testInvoiceVerificationConnection(aliyunConfig)).rejects.toThrow(
      "InvalidAccessKeyId.NotFound"
    );

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            Response: { Error: { Code: "InvalidParameterValue.MissingParameter", Message: "缺少参数" } },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      )
    );
    await expect(testInvoiceVerificationConnection(tencentConfig)).resolves.toMatchObject({
      success: true,
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            Response: { Error: { Code: "AuthFailure.SignatureFailure", Message: "签名错误" } },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      )
    );
    await expect(testInvoiceVerificationConnection(tencentConfig)).rejects.toThrow(
      "AuthFailure.SignatureFailure"
    );
  });
});
