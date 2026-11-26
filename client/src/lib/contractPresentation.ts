import type { ContractAssetOption, ContractAssetSnapshot, ContractDocument } from "@shared/contractDocument";
import { escapePrintHtml, openA4PrintDocument } from "./a4Print";

export const HISTORICAL_CONTRACT_BODY = "历史合同仅保存摘要/附件，未归档正文";
export const assetKey = (asset: Pick<ContractAssetOption, "kind" | "id">) => `${asset.kind}:${asset.id}`;
export const commonCounterparty = (assets: ContractAssetOption[]) => {
  if (!assets.length || assets.some(asset => !asset.counterpartyName?.trim())) return null;
  const owners = new Set(assets.map(asset => asset.counterpartyName!.trim()));
  return owners.size === 1 ? Array.from(owners)[0] : null;
};
export function assetArchiveText(assets: ContractAssetSnapshot[]) {
  if (!assets.length) return "系统档案清单：未关联设备";
  return "系统档案清单（保存快照，非实时档案）\n" + assets.map((asset, index) => [
    `${index + 1}. ${asset.label}（${asset.kind === "vehicle" ? "车辆" : "机械"} #${asset.id}）`,
    `车主/供应商：${asset.counterpartyName || "未录入"}`,
    ...asset.fields.map(field => `${field.label}：${field.value || "未录入"}`),
    `归档时间（UTC）：${asset.capturedAt}`,
  ].join("\n")).join("\n\n");
}
export function composeContractText(header: string, document: ContractDocument | null) {
  return `${header}\n\n${document?.body || HISTORICAL_CONTRACT_BODY}\n\n${assetArchiveText(document?.assets ?? [])}`;
}
export function buildContractPrintHtml(text: string, title = "合同正文与档案清单") {
  return `<h1>${escapePrintHtml(title)}</h1><hr class="rule" /><section style="font-size:12px;line-height:1.85;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word;orphans:3;widows:3">${escapePrintHtml(text)}</section>`;
}
export function printContractText(text: string, title = "合同正文与档案清单") {
  return openA4PrintDocument({ title, bodyHtml: buildContractPrintHtml(text, title), orientation: "portrait", marginMm: 12 });
}
