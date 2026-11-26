import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

describe("完整外包合同模板库", () => {
  it("提供三类合同正文、复制、打印和项目合同草稿套用能力", () => {
    const source = readFileSync(fileURLToPath(new URL("./FullContractTemplates.tsx", import.meta.url)), "utf8");

    expect(source).toContain("附属工程外包合同（业务草案）");
    expect(source).toContain("渣土车运输合同（业务草案）");
    expect(source).toContain("工程机械租赁合同（业务草案）");
    expect(source).toContain("复制正文");
    expect(source).toContain("打印");
    expect(source).toContain("项目法务或律师审阅");
    expect(source).toContain("完整合同预览");
    expect(source).toContain("甲方（盖章）");
    expect(source).toContain("设备详见系统档案清单");
    expect(source).toContain("油料、司机、维修与费用分配");
    expect(source).toContain("项目部可以每月通过工资发放渠道代付设备租赁费");
    expect(source).toContain("合格设备操作证");
    expect(source).toContain("刷边坡");
    expect(source).not.toContain("法律审定提示");
  });
});
