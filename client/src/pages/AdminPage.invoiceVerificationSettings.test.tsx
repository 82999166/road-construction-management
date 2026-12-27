import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (path: string) =>
  readFileSync(resolve(process.cwd(), path), "utf8").replace(/\s+/g, " ");

const adminSource = read("client/src/pages/AdminPage.tsx");
const mobileFinanceSource = read("client/src/pages/MobileFinancePage.tsx");
const financeRouterSource = read("server/routers/finance.ts");
const serviceSource = read("server/services/invoiceVerification.ts");

describe("发票自动核验配置与界面", () => {
  it("在系统设置的通知与接入分类提供阿里云/腾讯云密钥、自动核验开关与连接测试", () => {
    expect(adminSource).toContain("发票自动核验");
    expect(adminSource).toContain("启用发票自动核验");
    expect(adminSource).toContain("核验服务商");
    expect(adminSource).toContain("阿里云 OCR · VerifyVATInvoice");
    expect(adminSource).toContain("腾讯云 OCR · VatInvoiceVerifyNew");
    expect(adminSource).toContain("阿里云 AccessKey ID");
    expect(adminSource).toContain("阿里云 AccessKey Secret");
    expect(adminSource).toContain("腾讯云 SecretId");
    expect(adminSource).toContain("腾讯云 SecretKey");
    expect(adminSource).toContain("保存发票核验配置");
    expect(adminSource).toContain("测试发票核验连接");
    expect(adminSource).toContain(
      "trpc.admin.settings.getInvoiceVerificationConfiguration.useQuery"
    );
    expect(adminSource).toContain(
      "trpc.admin.settings.saveInvoiceVerificationConfiguration.useMutation"
    );
    expect(adminSource).toContain(
      "trpc.admin.settings.testInvoiceVerificationConfiguration.useMutation"
    );
    expect(adminSource).toContain("trpc.finance.verifyInvoice.useMutation");
  });

  it("发票登记后按开关自动核验，并支持手动立即核验", () => {
    expect(financeRouterSource).toContain(
      "scheduleInvoiceAutoVerification(autoVerifyOriginalId)"
    );
    expect(financeRouterSource).toContain("verifyInvoice: protectedProcedure");
    expect(financeRouterSource).toContain("verifyCode: z.string().trim().max(16)");
    expect(serviceSource).toContain("INVOICE_VERIFICATION_ENABLED");
    expect(serviceSource).toContain("VerifyVATInvoice");
    expect(serviceSource).toContain("VatInvoiceVerifyNew");
  });

  it("移动端登记发票时提供传统普票校验码后 6 位字段", () => {
    expect(mobileFinanceSource).toContain("校验码后6位（传统普票核验用）");
    expect(mobileFinanceSource).toContain("verifyCode: invoiceDraft.verifyCode.trim() || null");
  });
});
