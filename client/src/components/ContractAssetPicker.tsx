import { useMemo, useState } from "react";
import type { ContractAssetOption, ContractAssetSnapshot } from "@shared/contractDocument";
import { MAX_CONTRACT_ASSETS } from "@shared/contractDocument";
import { trpc } from "@/lib/trpc";
import { getUserFacingErrorMessage } from "@/lib/userFacingError";
import { assetKey } from "@/lib/contractPresentation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export type SelectedContractAsset = ContractAssetOption | ContractAssetSnapshot;
export function ContractAssetDetails({ assets }: { assets: SelectedContractAsset[] }) {
  return <div className="space-y-2">{assets.map(asset => <div key={assetKey(asset)} className="min-w-0 rounded-lg border bg-background p-3 text-xs [overflow-wrap:anywhere]">
    <p className="font-semibold">{asset.label}</p>
    <p className="mt-1 text-muted-foreground">车主/供应商：{asset.counterpartyName || "未录入"}</p>
    <dl className="mt-2 grid gap-1 sm:grid-cols-2">{asset.fields.map((field, index) => <div key={`${field.label}-${index}`}><dt className="inline text-muted-foreground">{field.label}：</dt><dd className="inline">{field.value || "未录入"}</dd></div>)}</dl>
    {"capturedAt" in asset ? <p className="mt-2 text-muted-foreground">保存快照 · 归档时间（UTC）：{asset.capturedAt}。停用或档案变化不自动回刷。</p> : <p className="mt-2 text-muted-foreground">当前档案参考，保存时由服务器捕获；未录入项需补充核验。</p>}
  </div>)}</div>;
}
export default function ContractAssetPicker({ projectId, contractType, selected, onChange }: {
  projectId: number;
  contractType: "transport" | "machinery_lease";
  selected: SelectedContractAsset[];
  onChange: (assets: SelectedContractAsset[]) => void;
}) {
  const [search, setSearch] = useState("");
  const input = useMemo(() => ({ projectId, contractType }), [projectId, contractType]);
  const query = trpc.contract.resourceOptions.useQuery(input, { retry: false, enabled: projectId > 0, placeholderData: undefined });
  const kind = contractType === "transport" ? "vehicle" : "machine";
  // Even retained query data cannot leak another project's resources into this session.
  const options = (query.data ?? []).filter(asset => asset.projectId === projectId && asset.kind === kind);
  const keyword = search.trim().toLocaleLowerCase();
  const filtered = options.filter(asset => `${asset.label} ${asset.counterpartyName ?? ""} ${asset.fields.map(field => field.value ?? "").join(" ")}`.toLocaleLowerCase().includes(keyword));
  const selectedKeys = new Set(selected.map(assetKey));
  const sourceLabel = kind === "vehicle" ? "系统车辆" : "系统设备（机械）";
  return <section aria-label="系统设备或车辆选择" className="space-y-3 rounded-xl border border-border bg-muted/30 p-3">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <p className="text-sm font-semibold">选择系统设备或车辆（{selected.length}/{MAX_CONTRACT_ASSETS}）</p>
        <div role="group" aria-label="系统设备或车辆来源" className="mt-2 flex flex-wrap gap-2 text-xs">
          <span className={`rounded-full px-2.5 py-1 ${kind === "vehicle" ? "bg-[#1f5956] text-white" : "bg-muted text-muted-foreground"}`}>系统车辆</span>
          <span className={`rounded-full px-2.5 py-1 ${kind === "machine" ? "bg-[#1f5956] text-white" : "bg-muted text-muted-foreground"}`}>系统设备（机械）</span>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">当前合同类型自动匹配：{sourceLabel}；只能选择本项目真实档案，保存时由服务器重新核验并生成快照。</p>
      </div>
      {selected.length > 0 ? <Button type="button" size="sm" variant="outline" onClick={() => onChange([])}>清除设备选择</Button> : null}
    </div>
    <Input aria-label="搜索系统设备" placeholder="搜索车牌、设备名称或老板/供应商" value={search} onChange={event => setSearch(event.target.value)} />
    {query.isLoading ? <p role="status" className="text-xs">正在加载本项目设备档案…</p> : query.isError ? <div role="alert" className="text-xs"><p>{getUserFacingErrorMessage(query.error, "设备档案加载失败")}</p><Button type="button" size="sm" variant="outline" onClick={() => void query.refetch()}>重试加载设备</Button></div> : !options.length ? <p className="text-xs text-muted-foreground">本项目暂无可选设备档案，请先在车辆/机械管理中录入；已有保存快照仍可保留或移除。</p> : !filtered.length ? <p className="text-xs text-muted-foreground">没有匹配的设备，请更换车牌、名称或老板关键词。</p> : <div className="max-h-48 space-y-1 overflow-y-auto">{filtered.map(asset => <label key={assetKey(asset)} className="flex cursor-pointer items-start gap-2 rounded border bg-background p-2 text-xs [overflow-wrap:anywhere]">
      <input type="checkbox" aria-label={`选择${asset.label}`} checked={selectedKeys.has(assetKey(asset))} disabled={!selectedKeys.has(assetKey(asset)) && selected.length >= MAX_CONTRACT_ASSETS} onChange={event => {
        if (event.target.checked) { if (selected.length < MAX_CONTRACT_ASSETS) onChange([...selected, asset]); }
        else onChange(selected.filter(item => assetKey(item) !== assetKey(asset)));
      }} />
      <span className="min-w-0">{asset.label}<span className="block text-muted-foreground">车主/供应商：{asset.counterpartyName || "未录入"}</span></span>
    </label>)}</div>}
    {selected.length >= MAX_CONTRACT_ASSETS ? <p role="status" className="text-xs">最多选择20项，请先取消一项再添加。</p> : null}
    {selected.length ? <div className="space-y-2"><ContractAssetDetails assets={selected} />{selected.map(asset => <Button key={assetKey(asset)} type="button" size="sm" variant="outline" className="max-w-full whitespace-normal break-words" onClick={() => onChange(selected.filter(item => assetKey(item) !== assetKey(asset)))}>取消选择：{asset.label}</Button>)}</div> : <p className="text-xs text-muted-foreground">尚未关联设备；系统不以司机姓名代填车主，不自动覆盖联系人、单价或租期。</p>}
  </section>;
}
