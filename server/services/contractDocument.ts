import { TRPCError } from "@trpc/server";
import { and, asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { machines, transportVehicles } from "../../drizzle/schema";
import {
  MAX_CONTRACT_ASSETS,
  MAX_CONTRACT_BODY_LENGTH,
  type ContractAssetKind,
  type ContractAssetOption,
  type ContractAssetRef,
  type ContractAssetSnapshot,
  type ContractDocument,
} from "../../shared/contractDocument";
import { decryptSecret } from "./secretVault";
import type { EvidenceTransaction } from "./evidenceIntegrity";

export const contractAssetRefsInput = z.array(z.object({
  kind: z.enum(["vehicle", "machine"]),
  id: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
}).strict()).max(MAX_CONTRACT_ASSETS).superRefine((refs, ctx) => {
  const keys = refs.map(ref => `${ref.kind}:${ref.id}`);
  if (new Set(keys).size !== keys.length)
    ctx.addIssue({ code: "custom", message: "合同设备不能重复选择" });
});
export const contractBodyInput = z.string().max(MAX_CONTRACT_BODY_LENGTH).nullable().optional();

function kindForContract(contractType: string): ContractAssetKind | null {
  return contractType === "transport" ? "vehicle" : contractType === "machinery_lease" ? "machine" : null;
}
function badRequest(message: string): never { throw new TRPCError({ code: "BAD_REQUEST", message }); }
const text = (value: unknown): string | null => value === null || value === undefined || value === "" ? null : String(value);
const vehicleFields = {
  id: transportVehicles.id, projectId: transportVehicles.projectId,
  plateNo: transportVehicles.plateNo, vehicleType: transportVehicles.vehicleType,
  ownerName: transportVehicles.ownerName, driverName: transportVehicles.driverName,
  driverPhoneEncrypted: transportVehicles.driverPhoneEncrypted,
  boxLengthMeters: transportVehicles.boxLengthMeters, boxWidthMeters: transportVehicles.boxWidthMeters,
  boxHeightMeters: transportVehicles.boxHeightMeters, payloadTons: transportVehicles.payloadTons,
  status: transportVehicles.status,
};
const machineFields = {
  id: machines.id, projectId: machines.projectId, code: machines.code, name: machines.name,
  model: machines.model, plateOrAssetNo: machines.plateOrAssetNo, supplierName: machines.supplierName,
  driverName: machines.driverName, driverPhoneEncrypted: machines.driverPhoneEncrypted,
  ownership: machines.ownership, status: machines.status,
};
type Vehicle = Pick<typeof transportVehicles.$inferSelect, keyof typeof vehicleFields>;
type Machine = Pick<typeof machines.$inferSelect, keyof typeof machineFields>;
function vehicleOption(row: Vehicle): ContractAssetOption {
  return {
    kind: "vehicle", id: row.id, projectId: row.projectId,
    label: row.plateNo, counterpartyName: text(row.ownerName),
    fields: [
      { label: "车牌号", value: text(row.plateNo) },
      { label: "车辆类型", value: row.vehicleType === "dump_truck" ? "渣土车" : text(row.vehicleType) },
      { label: "车主/所属方", value: text(row.ownerName) },
      { label: "实际司机", value: text(row.driverName) },
      { label: "司机电话", value: row.driverPhoneEncrypted ? text(decryptSecret(row.driverPhoneEncrypted)) : null },
      { label: "车厢长度（米）", value: text(row.boxLengthMeters) },
      { label: "车厢宽度（米）", value: text(row.boxWidthMeters) },
      { label: "车厢高度（米）", value: text(row.boxHeightMeters) },
      { label: "登记载重（吨）", value: text(row.payloadTons) },
    ],
  };
}
function machineOption(row: Machine): ContractAssetOption {
  return {
    kind: "machine", id: row.id, projectId: row.projectId!,
    label: `${row.code} · ${row.name}`, counterpartyName: text(row.supplierName),
    fields: [
      { label: "机械编号", value: text(row.code) },
      { label: "机械名称", value: text(row.name) },
      { label: "型号", value: text(row.model) },
      { label: "车牌/资产号", value: text(row.plateOrAssetNo) },
      { label: "供应商/出租方", value: text(row.supplierName) },
      { label: "实际司机", value: text(row.driverName) },
      { label: "司机电话", value: row.driverPhoneEncrypted ? text(decryptSecret(row.driverPhoneEncrypted)) : null },
      { label: "权属", value: row.ownership === "leased" ? "外租" : "自有" },
    ],
  };
}

/** Contract read authority is checked by the router; no transport/machinery management authority needed.
 * Only project-local asset columns are queried, never global people, bank, ID or lease-price tables. */
export async function listContractResourceOptions(db: EvidenceTransaction, projectId: number, contractType: string): Promise<ContractAssetOption[]> {
  const kind = kindForContract(contractType);
  if (!kind) badRequest("此合同类型不支持选择车辆或机械");
  if (kind === "vehicle") {
    const rows = await db.select(vehicleFields).from(transportVehicles).where(and(
      eq(transportVehicles.projectId, projectId), eq(transportVehicles.status, "active"), eq(transportVehicles.vehicleType, "dump_truck"),
    )).orderBy(asc(transportVehicles.id));
    return rows.map(vehicleOption);
  }
  const rows = await db.select(machineFields).from(machines).where(and(
    eq(machines.projectId, projectId), inArray(machines.status, ["idle", "working", "repairing"]),
  )).orderBy(asc(machines.id));
  // Owned assets remain selectable for truthful project documentation; never invent a lessor or rent.
  return rows.sort((a: Machine, b: Machine) => Number(b.ownership === "leased") - Number(a.ownership === "leased") || a.id - b.id).map(machineOption);
}

/** Invoke only after locking the real project/contract and reauthorising.
 * Historical snapshots are immutable evidence, not live foreign-key views: retained snapshots are
 * neither refreshed nor rejected merely because an archive was subsequently changed/deactivated.
 * Newly selected resources are locked individually in stable kind/ID order and validated afresh. */
export async function prepareContractDocument(tx: EvidenceTransaction, input: {
  projectId: number; contractType: string; contractBody?: string | null; assetRefs?: ContractAssetRef[];
}, existing?: { contractType: string; contractDocument: ContractDocument | null }): Promise<ContractDocument | null> {
  const previous = existing?.contractDocument ?? null;
  const retained = previous?.assets ?? [];
  const kind = kindForContract(input.contractType);
  if (input.assetRefs === undefined && retained.some(asset => asset.kind !== kind))
    badRequest("变更合同类型时须明确清除不匹配的原设备");
  const refs = input.assetRefs ?? retained.map(({ kind, id }) => ({ kind, id }));
  if (refs.length && (!kind || refs.some(ref => ref.kind !== kind)))
    badRequest("所选设备与合同类型不匹配，此合同类型不支持该设备");
  if (input.contractBody === undefined && input.assetRefs === undefined) return previous;

  const original = new Map(retained.map(asset => [`${asset.kind}:${asset.id}`, asset]));
  const captured = new Map<string, ContractAssetSnapshot>();
  // Only same-type edits may retain the original snapshot. Type changes never recycle old details.
  const additions = refs.filter(ref => existing?.contractType !== input.contractType || !original.has(`${ref.kind}:${ref.id}`));
  additions.sort((a, b) => a.kind.localeCompare(b.kind) || a.id - b.id);
  for (const ref of additions) {
    let option: ContractAssetOption;
    if (ref.kind === "vehicle") {
      const [row] = await tx.select(vehicleFields).from(transportVehicles).where(eq(transportVehicles.id, ref.id)).limit(1).for("update");
      if (!row || row.projectId !== input.projectId || row.status !== "active" || row.vehicleType !== "dump_truck")
        badRequest("车辆不存在、不属于本项目、已停用或不是渣土车");
      option = vehicleOption(row);
    } else {
      const [row] = await tx.select(machineFields).from(machines).where(eq(machines.id, ref.id)).limit(1).for("update");
      if (!row || row.projectId !== input.projectId || !["idle", "working", "repairing"].includes(row.status))
        badRequest("机械不存在、不属于本项目或已退场/报废");
      option = machineOption(row);
    }
    captured.set(`${ref.kind}:${ref.id}`, { ...option, capturedAt: new Date().toISOString() });
  }
  return {
    version: 1,
    body: input.contractBody === undefined ? previous?.body ?? "" : input.contractBody ?? "",
    assets: refs.map(ref => captured.get(`${ref.kind}:${ref.id}`) ?? original.get(`${ref.kind}:${ref.id}`)!),
  };
}
