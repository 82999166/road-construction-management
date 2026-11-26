import { describe, expect, it, vi } from "vitest";
import {
  contractAssetRefsInput,
  prepareContractDocument,
} from "./services/contractDocument";
import type { ContractDocument } from "../shared/contractDocument";

function fakeTx(row: Record<string, unknown> | undefined) {
  const calls: string[] = [];
  const tx = {
    calls,
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          limit: vi.fn(() => ({
            for: vi.fn(async (mode: string) => {
              calls.push(mode);
              return row ? [row] : [];
            }),
          })),
        })),
      })),
    })),
  };
  return tx;
}

const vehicle = {
  id: 11,
  projectId: 10,
  plateNo: "渝A·测试01",
  vehicleType: "dump_truck",
  ownerName: "测试车队",
  driverName: "测试司机",
  driverPhoneEncrypted: null,
  boxLengthMeters: "6.00",
  boxWidthMeters: "2.40",
  boxHeightMeters: "1.50",
  payloadTons: "30.00",
  status: "active",
};
const machine = {
  id: 21,
  projectId: 10,
  code: "JX-001",
  name: "测试挖掘机",
  model: "320",
  plateOrAssetNo: "ASSET-001",
  supplierName: "测试供应商",
  driverName: "测试操作员",
  driverPhoneEncrypted: null,
  ownership: "leased",
  status: "working",
};

const baseInput = {
  projectId: 10,
  contractType: "transport",
  contractBody: "运输正文",
  assetRefs: [{ kind: "vehicle" as const, id: 11 }],
};

describe("合同设备档案快照边界", () => {
  it("只接受设备身份引用，不接受客户端伪造的档案字段", () => {
    expect(contractAssetRefsInput.safeParse([{ kind: "vehicle", id: 11, label: "伪造车牌" }]).success).toBe(false);
    expect(contractAssetRefsInput.safeParse([{ kind: "vehicle", id: 11 }, { kind: "vehicle", id: 11 }]).success).toBe(false);
    expect(contractAssetRefsInput.safeParse(Array.from({ length: 21 }, (_, id) => ({ kind: "vehicle", id: id + 1 }))).success).toBe(false);
  });

  it("拒绝跨项目车辆、停用车辆和非渣土车型", async () => {
    await expect(prepareContractDocument(fakeTx({ ...vehicle, projectId: 99 }) as never, baseInput)).rejects.toThrow("车辆不存在、不属于本项目");
    await expect(prepareContractDocument(fakeTx({ ...vehicle, status: "inactive" }) as never, baseInput)).rejects.toThrow("车辆不存在、不属于本项目");
    await expect(prepareContractDocument(fakeTx({ ...vehicle, vehicleType: "pickup" }) as never, baseInput)).rejects.toThrow("车辆不存在、不属于本项目");
  });

  it("拒绝合同类型与设备类型不匹配，拒绝跨项目或退场机械", async () => {
    await expect(prepareContractDocument(fakeTx(machine) as never, {
      ...baseInput,
      contractType: "machinery_lease",
      assetRefs: [{ kind: "vehicle", id: 11 }],
    })).rejects.toThrow("所选设备与合同类型不匹配");
    await expect(prepareContractDocument(fakeTx({ ...machine, projectId: 99 }) as never, {
      ...baseInput,
      contractType: "machinery_lease",
      assetRefs: [{ kind: "machine", id: 21 }],
    })).rejects.toThrow("机械不存在、不属于本项目");
    await expect(prepareContractDocument(fakeTx({ ...machine, status: "retired" }) as never, {
      ...baseInput,
      contractType: "machinery_lease",
      assetRefs: [{ kind: "machine", id: 21 }],
    })).rejects.toThrow("机械不存在、不属于本项目");
  });

  it("从服务端真实档案捕获正文设备快照，不采信客户端详情", async () => {
    const tx = fakeTx(vehicle);
    const document = await prepareContractDocument(tx as never, baseInput);
    expect(document).toMatchObject({
      version: 1,
      body: "运输正文",
      assets: [{ kind: "vehicle", id: 11, projectId: 10, label: "渝A·测试01", counterpartyName: "测试车队" }],
    });
    expect(document?.assets[0]?.fields).toEqual(expect.arrayContaining([
      { label: "车牌号", value: "渝A·测试01" },
      { label: "实际司机", value: "测试司机" },
    ]));
    expect(document?.assets[0]?.capturedAt).toEqual(expect.any(String));
    expect(tx.calls).toEqual(["update"]);
  });

  it("同类型编辑省略正文和设备字段时保留历史快照，不刷新档案", async () => {
    const historical: ContractDocument = {
      version: 1,
      body: "历史已归档正文",
      assets: [{
        kind: "vehicle", id: 11, projectId: 10, label: "渝A·测试01", counterpartyName: "测试车队",
        fields: [{ label: "车牌号", value: "渝A·测试01" }], capturedAt: "2026-11-26T00:00:00.000Z",
      }],
    };
    const tx = fakeTx(vehicle);
    const result = await prepareContractDocument(tx as never, {
      projectId: 10,
      contractType: "transport",
    }, { contractType: "transport", contractDocument: historical });
    expect(result).toBe(historical);
    expect(tx.select).not.toHaveBeenCalled();
  });

  it("编辑切换合同类型时不复用原设备快照，必须明确提供匹配设备", async () => {
    const historical: ContractDocument = {
      version: 1,
      body: "历史运输正文",
      assets: [{ ...((await prepareContractDocument(fakeTx(vehicle) as never, baseInput))!).assets[0] }],
    };
    await expect(prepareContractDocument(fakeTx(machine) as never, {
      projectId: 10,
      contractType: "machinery_lease",
      contractBody: "机械正文",
    }, { contractType: "transport", contractDocument: historical })).rejects.toThrow("变更合同类型时须明确清除不匹配的原设备");
  });
});
