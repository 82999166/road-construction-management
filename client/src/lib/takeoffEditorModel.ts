import { toChinaDateInput } from "@/lib/businessTime";
import type { FormulaParams, TakeoffMethodCode } from "@shared/measurementTakeoffCalculator";

export const TAKEOFF_UNITS = [
  { value: "m3", label: "方" }, { value: "m2", label: "平方米" },
  { value: "m", label: "米" }, { value: "t", label: "吨" },
  { value: "piece", label: "件" }, { value: "set", label: "套" }, { value: "other", label: "其他" },
] as const;
export type TakeoffUnit = (typeof TAKEOFF_UNITS)[number]["value"];
const TAKEOFF_UNIT_DISPLAY_MAP: Record<string, string> = {
  m3: "方",
  cubic_meter: "方",
  "m³": "方",
  立方米: "方",
  m2: "平方米",
  "m²": "平方米",
  m: "米",
  km: "公里",
  千米: "公里",
  t: "吨",
  ton: "吨",
  piece: "件",
  set: "套",
  other: "其他",
};
export function formatTakeoffUnit(unit: string | null | undefined): string {
  if (!unit) return "—";
  return TAKEOFF_UNIT_DISPLAY_MAP[unit] ?? unit;
}
export const TAKEOFF_MATERIAL_SOURCES = [
  { value: "self_purchase", label: "自购" },
  { value: "project_supplied", label: "项目部提供" },
] as const;
export type TakeoffMaterialCostSource = (typeof TAKEOFF_MATERIAL_SOURCES)[number]["value"];
export type TakeoffMeasurementRow = {
  item: string; location: string; length: number | null; width: number | null;
  height: number | null; count: number | null; quantity: number; calculation: string; remarks: string;
  methodCode?: TakeoffMethodCode | null; formulaParams?: FormulaParams; calculatedQuantity?: number | null;
  formulaSnapshot?: string; standardBasis?: string; calculationConfirmed?: boolean;
};
export type TakeoffEvidence = {
  evidenceId: number; fileName: string; mimeType: string; url: string;
  capturedAt: Date | string | null; description: string | null;
};
export type TakeoffDetail = {
  project: { id: number; name: string };
  submittedByName: string | null; reviewedByName: string | null; evidences: TakeoffEvidence[];
  record: {
    id: number; projectId: number; takeoffNo: string; measurementClaimId: number | null;
    workItem: string; workLocation: string; unit: TakeoffUnit; quantity: string | number;
    unitPrice: string | number; declaredAmount: string | number; takeoffDate: Date | string;
    materialCostSource?: TakeoffMaterialCostSource | null; materialCost?: string | number | null;
    status: string; submittedBy: number; reviewedBy: number | null; reviewedAt: Date | string | null;
    reviewNote: string | null; lockedAt: Date | string | null; createdAt: Date | string;
    updatedAt: Date | string; workDescription: string | null; measurementBasis: string | null;
    measurementRows: TakeoffMeasurementRow[] | null; version: string;
  };
};
export type TakeoffDraft = {
  measurementClaimId: string; workItem: string; workLocation: string; unit: TakeoffUnit;
  quantity: string; unitPrice: string; takeoffDate: string; workDescription: string | null;
  measurementBasis: string | null; measurementRows: TakeoffMeasurementRow[] | null;
  materialCostSource: TakeoffMaterialCostSource | null; materialCost: string;
};
export type TakeoffSaveInput = {
  id?: number; projectId: number; measurementClaimId: number | null;
  workItem: string; workLocation: string; unit: TakeoffUnit; quantity: number; unitPrice: number;
  materialCostSource: TakeoffMaterialCostSource | null; materialCost: number | null;
  takeoffDate: string; workDescription?: string; measurementBasis?: string;
  measurementRows?: TakeoffMeasurementRow[]; attachmentEvidenceIds?: number[]; expectedVersion?: string;
  documentRequestKey?: string;
};
export function emptyTakeoffDraft(): TakeoffDraft {
  return { measurementClaimId: "", workItem: "", workLocation: "", unit: "m3", quantity: "", unitPrice: "",
    takeoffDate: toChinaDateInput(new Date()), workDescription: "", measurementBasis: "", measurementRows: [],
    materialCostSource: "self_purchase", materialCost: "" };
}
export function draftFromDetail(detail: TakeoffDetail): TakeoffDraft {
  const r = detail.record;
  return { measurementClaimId: r.measurementClaimId ? String(r.measurementClaimId) : "", workItem: r.workItem,
    workLocation: r.workLocation, unit: r.unit, quantity: String(r.quantity), unitPrice: String(r.unitPrice),
    takeoffDate: toChinaDateInput(r.takeoffDate), workDescription: r.workDescription,
    measurementBasis: r.measurementBasis, measurementRows: r.measurementRows,
    materialCostSource: r.materialCostSource ?? null, materialCost: r.materialCost == null ? "" : String(r.materialCost) };
}
export function emptyMeasurementRow(): TakeoffMeasurementRow {
  return { item: "", location: "", length: null, width: null, height: null, count: null, quantity: 0, calculation: "", remarks: "" };
}
const finiteNonnegative = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
export function validMeasurementRow(value: unknown): value is TakeoffMeasurementRow {
  if (!value || typeof value !== "object") return false;
  const r = value as Record<string, unknown>;
  return ([ ["item", 120], ["location", 200], ["calculation", 500], ["remarks", 500], ["formulaSnapshot", 1000], ["standardBasis", 1000] ] as const)
    .every(([key, max]) => r[key] === undefined || typeof r[key] === "string" && (r[key] as string).length <= max)
    && (["length", "width", "height", "count", "calculatedQuantity"] as const).every(key => r[key] === null || r[key] === undefined || finiteNonnegative(r[key]))
    && (r.methodCode === undefined || r.methodCode === null || typeof r.methodCode === "string")
    && (r.formulaParams === undefined || Boolean(r.formulaParams && typeof r.formulaParams === "object" && !Array.isArray(r.formulaParams) && Object.values(r.formulaParams as Record<string, unknown>).every(finiteNonnegative)))
    && (r.calculationConfirmed === undefined || typeof r.calculationConfirmed === "boolean")
    && finiteNonnegative(r.quantity);
}
/** 只白名单普通字段；不恢复附件ID、签名URL、业务关联或文件字节。 */
export function ordinaryTakeoffDraft(d: TakeoffDraft) {
  return { workItem: d.workItem, workPosition: d.workLocation, unit: d.unit, quantity: d.quantity,
    unitPrice: d.unitPrice, takeoffDate: d.takeoffDate, workDescription: d.workDescription,
    measurementBasis: d.measurementBasis, materialCostSource: d.materialCostSource, materialCost: d.materialCost,
    measurementRows: d.measurementRows?.map(row => ({
      item: row.item, position: row.location, length: row.length, width: row.width, height: row.height,
      count: row.count, quantity: row.quantity, calculation: row.calculation, remarks: row.remarks,
      ...(row.methodCode ? { methodCode: row.methodCode, formulaParams: row.formulaParams ?? {}, calculatedQuantity: row.calculatedQuantity ?? null, formulaSnapshot: row.formulaSnapshot ?? "", standardBasis: row.standardBasis ?? "", calculationConfirmed: Boolean(row.calculationConfirmed) } : {}),
    })) ?? null };
}
export function restoreOrdinaryTakeoffDraft(value: unknown): Partial<TakeoffDraft> {
  if (!value || typeof value !== "object") return {};
  const v = value as Record<string, unknown>;
  const result: Partial<TakeoffDraft> = {};
  for (const [key, max] of [["workItem", 200], ["quantity", 50], ["unitPrice", 50], ["materialCost", 50], ["workDescription", 10000], ["measurementBasis", 2000]] as const) {
    if (typeof v[key] === "string" && v[key].length <= max) result[key] = v[key];
    else if ((key === "workDescription" || key === "measurementBasis") && v[key] === null) result[key] = null;
  }
  const position = v.workPosition ?? v.workLocation;
  if (typeof position === "string" && position.length <= 200) result.workLocation = position;
  if (TAKEOFF_UNITS.some(unit => unit.value === v.unit)) result.unit = v.unit as TakeoffUnit;
  if (TAKEOFF_MATERIAL_SOURCES.some(source => source.value === v.materialCostSource)) result.materialCostSource = v.materialCostSource as TakeoffMaterialCostSource;
  else if (v.materialCostSource === null) result.materialCostSource = null;
  if (typeof v.takeoffDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v.takeoffDate)) result.takeoffDate = v.takeoffDate;
  if (v.measurementRows === null) result.measurementRows = null;
  else if (Array.isArray(v.measurementRows) && v.measurementRows.length <= 100) {
    const rows = v.measurementRows.map(row => {
      if (!row || typeof row !== "object") return row;
      const item = row as Record<string, unknown>;
      return { ...item, location: item.position ?? item.location ?? "" };
    });
    if (rows.every(validMeasurementRow)) result.measurementRows = rows.map(r => ({ item: r.item, location: r.location,
      length: r.length, width: r.width, height: r.height, count: r.count, quantity: r.quantity,
      calculation: r.calculation, remarks: r.remarks, ...(r.methodCode ? { methodCode: r.methodCode, formulaParams: r.formulaParams ?? {}, calculatedQuantity: r.calculatedQuantity ?? null, formulaSnapshot: r.formulaSnapshot ?? "", standardBasis: r.standardBasis ?? "", calculationConfirmed: Boolean(r.calculationConfirmed) } : {}) }));
  }
  return result;
}
export function takeoffSaveInput(d: TakeoffDraft, projectId: number, id: number | undefined, version: string | undefined, attachmentEvidenceIds: number[]): TakeoffSaveInput {
  if (!projectId || d.workItem.trim().length < 2 || d.workLocation.trim().length < 2 || !d.takeoffDate) throw new Error("请完整填写工程项目、位置和日期");
  if (!d.quantity.trim() || !Number.isFinite(Number(d.quantity)) || Number(d.quantity) <= 0 || !d.unitPrice.trim() || !Number.isFinite(Number(d.unitPrice)) || Number(d.unitPrice) < 0) throw new Error("工程量须大于零，单价须为非负有限数字");
  if (d.materialCost.trim() && (!Number.isFinite(Number(d.materialCost)) || Number(d.materialCost) < 0)) throw new Error("材料费用须为非负有限数字");
  if (id && !version) throw new Error("记录版本缺失，请重新读取后编辑");
  if (d.workDescription && d.workDescription.length > 10000 || d.measurementBasis && d.measurementBasis.length > 2000) throw new Error("工程说明或计量依据超出长度限制");
  if (d.measurementRows && (d.measurementRows.length > 100 || !d.measurementRows.every(validMeasurementRow))) throw new Error("测量明细须为有限非负数，文字不得超长");
  if (attachmentEvidenceIds.length > 20 || attachmentEvidenceIds.some(value => !Number.isSafeInteger(value) || value <= 0)) throw new Error("新增现场图片 ID 无效或超过 20 张");
  return { id, projectId, measurementClaimId: d.measurementClaimId ? Number(d.measurementClaimId) : null,
    workItem: d.workItem.trim(), workLocation: d.workLocation.trim(), unit: d.unit,
    quantity: Number(d.quantity), unitPrice: Number(d.unitPrice), materialCostSource: d.materialCostSource,
    materialCost: d.materialCost.trim() ? Number(d.materialCost) : null, takeoffDate: d.takeoffDate,
    ...(d.workDescription === null ? {} : { workDescription: d.workDescription }),
    ...(d.measurementBasis === null ? {} : { measurementBasis: d.measurementBasis }),
    ...(d.measurementRows === null ? {} : { measurementRows: d.measurementRows }),
    ...(attachmentEvidenceIds.length ? { attachmentEvidenceIds: [...attachmentEvidenceIds] } : {}),
    ...(id ? { expectedVersion: version } : {}) };
}

export type TakeoffCreateAttempt = { fingerprint: string; key: string };
/** 同一新建业务输入重试使用同一键；编辑不创建键，普通设备草稿不保存此键。 */
export function takeoffCreateAttempt(input: TakeoffSaveInput, previous: TakeoffCreateAttempt | null, createKey: () => string): TakeoffCreateAttempt | null {
  if (input.id) return null;
  const { documentRequestKey: _key, ...businessInput } = input;
  const fingerprint = JSON.stringify(businessInput);
  return previous?.fingerprint === fingerprint ? previous : { fingerprint, key: createKey() };
}
