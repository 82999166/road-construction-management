import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getTableName } from "drizzle-orm";
import { encryptSecret } from "./secretVault";

const state = vi.hoisted(() => ({
  db: null as unknown,
}));

vi.mock("../db", () => ({ getDb: async () => state.db }));

import {
  INVOICE_VERIFICATION_SETTING_KEYS,
  verifyInvoiceOriginalById,
} from "./invoiceVerification";

type Row = Record<string, unknown>;

function createFakeDb(input: {
  settings: Row[];
  original: Row;
}) {
  const writes: { table: string; values: Row }[] = [];
  const db = {
    select: () => ({
      from: (table: unknown) => {
        const name = getTableName(table as never);
        return {
          where: () => {
            const rows =
              name === "system_settings"
                ? input.settings
                : name === "financial_invoice_originals"
                  ? [input.original]
                  : [];
            const promise = Promise.resolve(rows);
            return {
              limit: () => promise,
              then: (
                resolve: (value: Row[]) => unknown,
                reject: (reason: unknown) => unknown
              ) => promise.then(resolve, reject),
            };
          },
        };
      },
    }),
    update: (table: unknown) => ({
      set: (values: Row) => ({
        where: async () => {
          writes.push({ table: getTableName(table as never), values });
          if (getTableName(table as never) === "financial_invoice_originals") {
            Object.assign(input.original, values);
          }
          return [{ affectedRows: 1 }];
        },
      }),
    }),
    insert: (table: unknown) => ({
      values: async (values: Row) => {
        writes.push({ table: getTableName(table as never), values });
        return [{ insertId: 1 }];
      },
    }),
  };
  return { db, writes };
}

const aliyunSettings = (): Row[] => {
  process.env.JWT_SECRET ||= "invoice-verification-test-secret";
  return [
    {
      settingKey: INVOICE_VERIFICATION_SETTING_KEYS.provider,
      valueJson: "aliyun",
      secretEncrypted: null,
    },
    {
      settingKey: INVOICE_VERIFICATION_SETTING_KEYS.enabled,
      valueJson: "true",
      secretEncrypted: null,
    },
    {
      settingKey: INVOICE_VERIFICATION_SETTING_KEYS.aliyunAccessKeyId,
      valueJson: null,
      secretEncrypted: encryptSecret("ak-id"),
    },
    {
      settingKey: INVOICE_VERIFICATION_SETTING_KEYS.aliyunAccessKeySecret,
      valueJson: null,
      secretEncrypted: encryptSecret("ak-secret"),
    },
  ];
};

const originalRow = (overrides: Row = {}): Row => ({
  id: 1,
  invoiceNo: "26112000000123456789",
  invoiceCode: null,
  invoiceType: "vat_special",
  totalAmount: "106.00",
  totalTaxAmount: "6.00",
  issuedAt: "2026-12-20",
  verifyCode: null,
  verificationStatus: "pending",
  verificationReference: null,
  verificationCheckedAt: null,
  status: "issued",
  createdBy: 9,
  ...overrides,
});

const aliyunSuccessFetch = () =>
  vi.fn(async () =>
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

beforeEach(() => {
  process.env.JWT_SECRET ||= "invoice-verification-test-secret";
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("发票核验结果回写", () => {
  it("核验一致时回写 external_verified、参考号与时间，并写入审计日志", async () => {
    const original = originalRow();
    const fake = createFakeDb({ settings: aliyunSettings(), original });
    state.db = fake.db;
    const fetchMock = aliyunSuccessFetch();
    vi.stubGlobal("fetch", fetchMock);

    const outcome = await verifyInvoiceOriginalById(1);
    expect(outcome).toMatchObject({ status: "verified", provider: "aliyun" });
    expect(original.verificationStatus).toBe("external_verified");
    expect(String(original.verificationReference)).toMatch(/^阿里云 OCR\[001\]/);
    expect(original.verificationCheckedAt).toBeInstanceOf(Date);
    const audit = fake.writes.find(item => item.table === "audit_logs");
    expect(audit?.values).toMatchObject({
      userId: 9,
      module: "finance",
      action: "auto_verify_invoice_original",
      targetId: "1",
    });
  });

  it("核验不一致时标记 failed，不改变会计认证状态", async () => {
    const original = originalRow();
    const fake = createFakeDb({ settings: aliyunSettings(), original });
    state.db = fake.db;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            RequestId: "req-1",
            Data: JSON.stringify({ code: "006", msg: "发票信息不一致", data: null }),
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      )
    );
    const outcome = await verifyInvoiceOriginalById(1, { actorUserId: 7 });
    expect(outcome?.status).toBe("mismatch");
    expect(original.verificationStatus).toBe("failed");
    expect(String(original.verificationReference)).toContain("发票信息不一致");
    const audit = fake.writes.find(item => item.table === "audit_logs");
    expect(audit?.values).toMatchObject({ userId: 7, action: "verify_invoice_original" });
  });

  it("自动核验开关关闭时跳过，不调用服务商也不回写", async () => {
    const original = originalRow();
    const settings = aliyunSettings().map(row =>
      row.settingKey === INVOICE_VERIFICATION_SETTING_KEYS.enabled
        ? { ...row, valueJson: "false" }
        : row
    );
    const fake = createFakeDb({ settings, original });
    state.db = fake.db;
    const fetchMock = aliyunSuccessFetch();
    vi.stubGlobal("fetch", fetchMock);

    await expect(verifyInvoiceOriginalById(1)).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(original.verificationStatus).toBe("pending");
    expect(fake.writes).toHaveLength(0);
  });

  it("已人工核验的原件不再重复调用服务商", async () => {
    const original = originalRow({ verificationStatus: "manual_verified" });
    const fake = createFakeDb({ settings: aliyunSettings(), original });
    state.db = fake.db;
    const fetchMock = aliyunSuccessFetch();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      verifyInvoiceOriginalById(1, { requireEnabled: false })
    ).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(original.verificationStatus).toBe("manual_verified");
  });
});
