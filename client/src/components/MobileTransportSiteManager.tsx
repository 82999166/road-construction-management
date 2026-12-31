import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TransportSiteAddressPicker, type PickedSiteCoordinates } from "@/components/TransportSiteAddressPicker";
import { trpc } from "@/lib/trpc";
import { getUserFacingErrorMessage } from "@/lib/userFacingError";
import { LocateFixed, MapPin, Pencil, Plus, Route, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

type SiteDraft = {
  id: number | null;
  siteType: "load" | "unload";
  name: string;
  address: string;
  coordinates: PickedSiteCoordinates | null;
  administratorUserId: string;
  minimumTransitMinutes: string;
  minimumTransitEnabled: boolean;
  unloadGeofenceMeters: string;
  unloadGeofenceEnabled: boolean;
  status: "active" | "disabled";
};

/** 手机端与PC端共用 transport.saveSite / transport.listSites，避免跨端地点与路线数据漂移。 */
export function MobileTransportSiteManager({ projectId, canManage, onConfigureRoutes, compact = false, triggerVariant = "card" }: { projectId: number; canManage: boolean; onConfigureRoutes?: () => void; compact?: boolean; triggerVariant?: "card" | "icon" }) {
  const utils = trpc.useUtils();
  const sites = trpc.transport.listSites.useQuery({ projectId }, { enabled: Boolean(projectId) && canManage, retry: false });
  const [draft, setDraft] = useState<SiteDraft | null>(null);
  const [siteSettingsOpen, setSiteSettingsOpen] = useState(false);
  const [locationStatus, setLocationStatus] = useState("");
  const reverseGeocode = trpc.location.reverseGeocode.useMutation({ onError: error => setLocationStatus(getUserFacingErrorMessage(error, "定位地址解析失败，请稍后重试")) });
  const saveSite = trpc.transport.saveSite.useMutation({
    onSuccess: async (_, variables) => {
      toast.success(variables.id ? "现场地点已更新，路线候选已刷新" : "新现场地点已添加，可立即用于设置路线");
      setDraft(null);
      await Promise.all([utils.transport.listSites.invalidate(), utils.transport.listRoutePresets.invalidate()]);
    },
    onError: error => toast.error(getUserFacingErrorMessage(error, "装卸土点保存失败，请稍后重试")),
  });

  if (!canManage || !projectId) return null;

  const openNew = () => {
    setLocationStatus("");
    setDraft({ id: null, siteType: "load", name: "", address: "", coordinates: null, administratorUserId: "", minimumTransitMinutes: "10", minimumTransitEnabled: true, unloadGeofenceMeters: "300", unloadGeofenceEnabled: true, status: "active" });
  };
  const openEdit = (site: NonNullable<typeof sites.data>[number]) => {
    setLocationStatus("");
    setDraft({ id: site.id, siteType: site.siteType, name: site.name, address: site.address ?? "", coordinates: null, administratorUserId: site.administratorUserId ? String(site.administratorUserId) : "", minimumTransitMinutes: String(site.minimumTransitMinutes), minimumTransitEnabled: site.minimumTransitEnabled, unloadGeofenceMeters: String(site.unloadGeofenceMeters), unloadGeofenceEnabled: site.unloadGeofenceEnabled, status: site.status });
  };
  const persist = () => {
    if (!draft) return;
    if (!draft.name.trim()) return toast.error(`请填写${draft.siteType === "load" ? "装土点" : "卸土点"}名称`);
    if (!draft.address.trim()) return toast.error("请填写可定位的中文详细地址");
    const minimumTransitMinutes = Number(draft.minimumTransitMinutes);
    const unloadGeofenceMeters = Number(draft.unloadGeofenceMeters);
    if (draft.siteType === "unload" && (!Number.isInteger(minimumTransitMinutes) || minimumTransitMinutes < 1)) return toast.error("最短运输时间至少为 1 分钟");
    if (draft.siteType === "unload" && (!Number.isInteger(unloadGeofenceMeters) || unloadGeofenceMeters < 30)) return toast.error("卸土定位容差至少为 30 米");
    saveSite.mutate({ id: draft.id ?? undefined, projectId, siteType: draft.siteType, name: draft.name.trim(), address: draft.address.trim(), latitude: draft.coordinates?.latitude, longitude: draft.coordinates?.longitude, administratorUserId: draft.administratorUserId ? Number(draft.administratorUserId) : null, minimumTransitMinutes, minimumTransitEnabled: draft.minimumTransitEnabled, unloadGeofenceMeters, unloadGeofenceEnabled: draft.unloadGeofenceEnabled, status: draft.status });
  };
  const autoFillCurrentAddress = () => {
    if (!("geolocation" in navigator)) return setLocationStatus("当前浏览器不支持定位，请手工填写中文详细地址");
    setLocationStatus("正在获取当前位置…");
    navigator.geolocation.getCurrentPosition(async position => {
      const coords: PickedSiteCoordinates = { latitude: position.coords.latitude, longitude: position.coords.longitude };
      try {
        setLocationStatus("正在转换为中文详细地址…");
        const result = await reverseGeocode.mutateAsync(coords);
        setDraft(current => current ? { ...current, address: result.address, coordinates: coords } : current);
        setLocationStatus("已自动获取中文详细地址；请继续确认或补充道路、桩号和场地名称");
      } catch {
        setDraft(current => current ? { ...current, coordinates: coords } : current);
      }
    }, error => {
      const reason = error.code === error.PERMISSION_DENIED
        ? "定位权限未授权，请在浏览器站点设置中允许定位，或手工填写地址"
        : error.code === error.TIMEOUT
          ? "定位超时，请移至信号较好位置后重试，或手工填写地址"
          : "暂时无法获取当前位置，请手工填写地址";
      setLocationStatus(reason);
    }, { enableHighAccuracy: true, timeout: 12_000, maximumAge: 60_000 });
  };

  const siteNameLabel = draft?.siteType === "unload" ? "卸土点名称" : "装土点名称";
  const siteNamePlaceholder = draft?.siteType === "unload" ? "例如：塔头02卸土场" : "例如：陶沙02取土场";

  return <>
    {triggerVariant === "icon" ? <button type="button" aria-label="装卸土点与路线设置" title="装卸土点与路线设置" className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-white/10 text-[#e7b779] active:scale-95" onClick={() => setSiteSettingsOpen(true)}><Route className="h-5 w-5" /></button> : <Card className="border border-[#c8ddd9] bg-[#f7fcfb] shadow-[0_6px_18px_rgba(43,91,83,.08)] print:hidden"><CardContent className={`flex items-center justify-between gap-2 ${compact ? "min-h-14 p-2" : "p-4"}`}><div className="min-w-0"><p className={`flex items-center gap-1.5 font-semibold text-[#245e56] ${compact ? "text-xs" : "text-sm"}`}><MapPin className="h-4 w-4 shrink-0" />装卸土点与路线设置</p><p className={`mt-0.5 text-[#5a766f] ${compact ? "text-[0.625rem] leading-3" : "text-xs leading-5"}`}>已配置 {sites.data?.length ?? 0} 个地点</p></div><Button size="sm" className={`shrink-0 bg-[#2d6f67] text-white hover:bg-[#245a54] ${compact ? "h-7 px-2 text-[0.6875rem]" : ""}`} onClick={() => setSiteSettingsOpen(true)}>配置</Button></CardContent></Card>}
    <Dialog open={siteSettingsOpen} onOpenChange={setSiteSettingsOpen}><DialogContent className="max-h-[90vh] overflow-y-auto"><DialogHeader><DialogTitle>装卸土点与运输路线配置</DialogTitle><DialogDescription>维护地点、中文详细地址和路线；手机端与 PC 后台使用同一套数据。</DialogDescription></DialogHeader><Button size="sm" className="mt-1 w-full bg-[#2d6f67] text-white hover:bg-[#245a54]" onClick={openNew}><Plus className="mr-1 h-3.5 w-3.5" />新增装卸土点</Button>{onConfigureRoutes ? <Button size="sm" variant="outline" className="mt-2 w-full border-[#3d776f] text-[#235d55]" onClick={() => { setSiteSettingsOpen(false); onConfigureRoutes(); }}><Route className="mr-1 h-3.5 w-3.5" />配置运输路线、公里数与运价</Button> : null}<div className="mt-3 space-y-2">
        {sites.isLoading ? <p className="rounded-lg bg-white p-3 text-center text-xs text-slate-500">正在读取现场地点…</p> : null}
        {!sites.isLoading && !sites.data?.length ? <p className="rounded-lg border border-dashed border-[#b9d0cb] bg-white p-3 text-center text-xs text-slate-500">暂无装卸土点。请使用上方入口新增地点并选择装土点或卸土点。</p> : null}
        {sites.data?.map(site => <div key={site.id} className="flex items-start justify-between gap-3 rounded-xl border border-[#dce9e6] bg-white p-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-800">{site.siteType === "load" ? "装土点" : "卸土点"} · {site.name}</p>
            <p className="mt-1 truncate text-xs text-slate-600">详细地址：{site.address || "未填写"}</p>
            <p className={`mt-1 text-[0.6875rem] ${site.addressResolved ? "text-[#30756d]" : "font-medium text-[#ad632c]"}`}>{site.addressResolved ? "详细地址已完成地图校验" : "详细地址待校验，不能用于安全卸土"}</p>
            {site.siteType === "unload" ? <p className="mt-1 text-[0.6875rem] leading-5 text-[#32665d]">统一安全阈值：最短 {site.minimumTransitMinutes} 分钟（{site.minimumTransitEnabled ? "硬拦截" : "仅提示"}）· 容差 {site.unloadGeofenceMeters} 米（{site.unloadGeofenceEnabled ? "硬拦截" : "仅提示"}）</p> : null}
          </div>
          <Button size="sm" variant="outline" className="shrink-0" onClick={() => openEdit(site)}><Pencil className="mr-1 h-3.5 w-3.5" />编辑</Button>
        </div>)}
      </div></DialogContent></Dialog>
    <Dialog open={Boolean(draft)} onOpenChange={open => !open && setDraft(null)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{draft?.id ? (draft.siteType === "load" ? "编辑装土点" : "编辑卸土点") : "新增装卸土点"}</DialogTitle>
          <DialogDescription>{draft?.siteType === "unload" ? "请维护中文详细地址和本卸土点统一安全阈值；所有驶向本点的路线自动使用。" : "请依次填写地点名称和中文详细地址。系统会在后台校验地址并保存围栏计算数据，页面不显示经纬度。"}</DialogDescription>
        </DialogHeader>
        {draft ? <div className="grid gap-4 py-2">
          <div className="grid grid-cols-2 gap-3">
            <div><Label>地点类型</Label><Select value={draft.siteType} onValueChange={value => setDraft(current => current ? { ...current, siteType: value as SiteDraft["siteType"] } : current)}><SelectTrigger className="mt-1"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="load">装土点</SelectItem><SelectItem value="unload">卸土点</SelectItem></SelectContent></Select></div>
            <div><Label>状态</Label><Select value={draft.status} onValueChange={value => setDraft(current => current ? { ...current, status: value as SiteDraft["status"] } : current)}><SelectTrigger className="mt-1"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="active">启用</SelectItem><SelectItem value="disabled">停用</SelectItem></SelectContent></Select></div>
          </div>
          <div>
            <Label>{siteNameLabel} <span className="text-[#b4532b]">*</span></Label>
            <Input className="mt-1" value={draft.name} placeholder={siteNamePlaceholder} onChange={event => setDraft(current => current ? { ...current, name: event.target.value } : current)} />
            <p className="mt-1 text-xs text-[#5a766f]">名称用于路线、运单和台账显示；自动获取定位不会修改此名称。</p>
          </div>
          {/* 中文详细地址：支持地图选点、自动获取定位和直接输入地址 */}
          <TransportSiteAddressPicker
            siteType={draft.siteType}
            address={draft.address}
            coordinates={draft.coordinates}
            required
            placeholder="点击“地图选点”选择，或输入省市区县 + 道路/桩号 + 场地名称"
            onChange={({ address, coordinates }) =>
              setDraft(current => (current ? { ...current, address, coordinates } : current))
            }
          />
          {locationStatus ? <p className="-mt-2 text-xs leading-5 text-[#5a766f]">{locationStatus}</p> : null}
          <div><Label>现场管理员用户 ID（可选）</Label><Input className="mt-1" inputMode="numeric" value={draft.administratorUserId} placeholder="例如：18" onChange={event => setDraft(current => current ? { ...current, administratorUserId: event.target.value } : current)} /></div>
          {draft.siteType === "unload" ? <section className="rounded-xl border border-[#b9d9d2] bg-[#f0faf7] p-3"><p className="flex items-center gap-1.5 text-sm font-semibold text-[#245e56]"><ShieldCheck className="h-4 w-4" />本卸土点统一安全阈值</p><p className="mt-1 text-xs leading-5 text-[#5a766f]">修改后，所有驶向本卸土点的路线立即使用同一规则；不影响历史运单。</p><div className="mt-3 grid gap-3"><label className="text-xs font-medium text-slate-700"><span className="flex items-center gap-2"><input type="checkbox" checked={draft.minimumTransitEnabled} onChange={event => setDraft(current => current ? { ...current, minimumTransitEnabled: event.target.checked } : current)} />最短运输时间：{draft.minimumTransitEnabled ? "硬拦截" : "仅提示"}</span><Input className="mt-2" type="number" min="1" value={draft.minimumTransitMinutes} onChange={event => setDraft(current => current ? { ...current, minimumTransitMinutes: event.target.value } : current)} /></label><label className="text-xs font-medium text-slate-700"><span className="flex items-center gap-2"><input type="checkbox" checked={draft.unloadGeofenceEnabled} onChange={event => setDraft(current => current ? { ...current, unloadGeofenceEnabled: event.target.checked } : current)} />卸土定位范围：{draft.unloadGeofenceEnabled ? "硬拦截" : "仅提示"}</span><Input className="mt-2" type="number" min="30" value={draft.unloadGeofenceMeters} onChange={event => setDraft(current => current ? { ...current, unloadGeofenceMeters: event.target.value } : current)} /></label></div></section> : null}
        </div> : null}
        <DialogFooter><Button variant="outline" onClick={() => setDraft(null)}>取消</Button><Button className="bg-[#2d6f67] hover:bg-[#245a54]" disabled={saveSite.isPending} onClick={persist}>{saveSite.isPending ? "正在校验地址…" : draft?.id ? "保存地点" : "新增地点"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}
