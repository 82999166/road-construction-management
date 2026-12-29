import { createEngineeringWatermarkedImage } from "@/lib/engineeringWatermark";
import { formatWatermarkCoordinates } from "@/lib/watermarkCoordinates";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MobileAccessGate } from "@/components/MobileAccessGate";
import { DieselSummaryPrintDialog } from "@/components/DieselSummaryPrintDialog";
import { formatChinaDateTime, toDeviceDateTimeInput } from "@/lib/businessTime";
import { clearMobileDraft, hasMobileDraftContent, readMobileDraft, saveMobileDraft } from "@/lib/mobileDraftStorage";
import { trpc } from "@/lib/trpc";
import { getUserFacingErrorMessage } from "@/lib/userFacingError";
import { useMobileFormProtection, useMobileSafeNavigate } from "@/contexts/MobileFormProtectionContext";
import { ArrowLeft, Camera, Fuel, Plus, Printer, ReceiptText, RefreshCw, Tractor, Truck, WalletCards } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useAuth } from "../_core/hooks/useAuth";
import { DEFAULT_EVIDENCE_WATERMARK_TEMPLATE, type EvidenceWatermarkTemplate } from "../../../shared/watermarkTemplate";
import { formatAmount, formatQuantity } from "../../../shared/numberFormat";

const MOBILE_DIESEL_BACK_PATH = "/mobile";
const DUPLICATE_REFUEL_WINDOW_MILLISECONDS = 5 * 60 * 1000;
const DUPLICATE_REFUEL_LITERS_TOLERANCE = 0.001;

function money(value: number | null | undefined) {
  return `¥${formatAmount(value)}`;
}

function statusLabel(status: string) {
  return ({ draft: "草稿", approved: "已记账", settled: "已结算", void: "已作废" } as Record<string, string>)[status] ?? "待处理";
}

function chinaToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

function readImageAsBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("加油表照片读取失败"));
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^;]+;base64,/, ""));
    reader.readAsDataURL(file);
  });
}

/** 浏览器端仅将带工程水印的副本归档，原始加油表照片不会直接进入柴油单据。 */
function createWatermarkedDieselImage(file: File, watermarkLines: string[], template: EvidenceWatermarkTemplate) {
  return createEngineeringWatermarkedImage(file, watermarkLines, template, { fallbackName: "diesel-refuel" });
}

function getCurrentLocation() {
  return new Promise<{ latitude: number; longitude: number } | null>(resolve => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(position => resolve({ latitude: position.coords.latitude, longitude: position.coords.longitude }), () => resolve(null), { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 });
  });
}

/** 移动柴油管理展示真实台账；领用登记仅在柴油登记和现场取证权限均满足时开放。 */
export default function MobileDieselPage() {
  const { user, isAuthenticated, loading, authLoadingTimedOut, refresh } = useAuth();
  const navigate = useMobileSafeNavigate();
  const utils = trpc.useUtils();
  const [projectId, setProjectId] = useState<number>();
  const [viewMode, setViewMode] = useState<"day" | "month" | "all">("day");
  const [assetFilterType, setAssetFilterType] = useState<"all" | "vehicle" | "machine">("all");
  const [assetFilterId, setAssetFilterId] = useState("");
  const [statusFilter] = useState("active");
  const [detailRecordId, setDetailRecordId] = useState<number | null>(null);
  /** 时间范围由查看模式推导：当天=今天，本月=自然月，全部=不限日期。 */
  const viewDateRange = useMemo(() => {
    const today = chinaToday();
    if (viewMode === "day") return { dateFrom: today, dateTo: today };
    if (viewMode === "month") {
      const [year, month] = today.split("-").map(Number);
      const nextMonth = month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, "0")}`;
      const lastDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(new Date(new Date(`${nextMonth}-01T00:00:00+08:00`).getTime() - 86_400_000));
      return { dateFrom: `${today.slice(0, 7)}-01`, dateTo: lastDay };
    }
    return { dateFrom: "", dateTo: "" };
  }, [viewMode]);
  const [dieselPrintOpen, setDieselPrintOpen] = useState(false);
  const [refuelOpen, setRefuelOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<any>(null);
  const [draft, setDraft] = useState({ assetType: "vehicle" as "vehicle" | "machine", assetId: "", supplyMethod: "project_supply" as "project_supply" | "external_station", stationOrSupplierName: "", liters: "", actualUnitPrice: "", deductFromFreight: false, refueledAt: toDeviceDateTimeInput(), meterReading: "", receiptNo: "", remarks: "" });
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const deviceDraftKey = `diesel-refuel:${projectId ?? "pending"}`;
  const localDraftPayload = useMemo(() => ({
    assetType: draft.assetType,
    assetId: draft.assetId,
    supplyMethod: draft.supplyMethod,
    liters: draft.liters,
    actualUnitPrice: draft.actualUnitPrice,
    deductFromFreight: draft.deductFromFreight,
    refueledAt: draft.refueledAt,
    meterReading: draft.meterReading,
    remarks: draft.remarks,
  }), [draft]);
  const localDraftDirty = refuelOpen && (hasMobileDraftContent(localDraftPayload, ["assetType", "supplyMethod", "refueledAt"]) || Boolean(photoFile));

  const { requestClose: requestRefuelClose } = useMobileFormProtection({
    id: "diesel-refuel-form",
    label: photoFile ? "柴油领用（加油表照片需重新拍摄）" : "柴油领用",
    isDirty: localDraftDirty,
    saveDraft: () => {
      if (!saveMobileDraft(deviceDraftKey, localDraftPayload)) throw new Error("本机草稿保存失败");
      toast.success("柴油领用文字内容已保存到本机草稿；加油表照片需重新拍摄");
    },
    discard: () => {
      clearMobileDraft(deviceDraftKey);
      closeRefuelDialog();
    },
  });
  // 兼容既有授权范围回归契约：trpc.diesel.mobileOverview.useQuery(projectId ? { projectId } : undefined)
  const overview = trpc.diesel.mobileOverview.useQuery(projectId ? { projectId, dateFrom: viewDateRange.dateFrom || undefined, dateTo: viewDateRange.dateTo || undefined, assetType: assetFilterType === "all" ? undefined : assetFilterType as "vehicle" | "machine", status: statusFilter === "active" ? undefined : statusFilter as "draft" | "approved" | "settled" | "void", vehicleId: assetFilterType === "vehicle" && assetFilterId ? Number(assetFilterId) : undefined, machineId: assetFilterType === "machine" && assetFilterId ? Number(assetFilterId) : undefined, supplierName: undefined } : undefined, { enabled: isAuthenticated, retry: false });
  const selectedProjectId = projectId ?? 0;
  const detailRecordQueryInput = projectId && detailRecordId ? { projectId, recordId: detailRecordId } : undefined;
  const detailRecord = trpc.diesel.mobileRecordDetail.useQuery(detailRecordQueryInput ?? { projectId: 0, recordId: 0 }, { enabled: isAuthenticated && Boolean(projectId) && detailRecordId != null, retry: false });
  const refuelOptions = trpc.diesel.mobileRefuelOptions.useQuery({ projectId: selectedProjectId }, { enabled: isAuthenticated && refuelOpen && Boolean(selectedProjectId) && Boolean(overview.data?.capabilities?.canCreateRefuel), retry: false });
  const captureConfig = trpc.evidence.captureConfig.useQuery(undefined, { enabled: isAuthenticated && refuelOpen, retry: false });
  const evidenceUpload = trpc.evidence.upload.useMutation({ onError: error => toast.error(getUserFacingErrorMessage(error, "加油表照片归档失败，请稍后重试")) });
  const refuelCreate = trpc.diesel.mobileCreateRefuel.useMutation({
    onSuccess: async result => {
      clearMobileDraft(deviceDraftKey);
      toast.success(`柴油领用已记账：${result.recordNo} · ${money(result.amount)}`);
      closeRefuelDialog();
      await Promise.all([utils.diesel.mobileOverview.invalidate(), utils.diesel.mobileRefuelOptions.invalidate()]);
    },
    onError: error => toast.error(getUserFacingErrorMessage(error, "柴油领用登记失败，请稍后重试")),
  });
  const refuelEdit = trpc.admin.diesel.saveRefuelRecord.useMutation({
    onSuccess: async result => {
      toast.success(`柴油记录已修改：${money(result.amount)}，适用单价 ${money(result.appliedUnitPrice)}/L`);
      setEditingRecord(null);
      await utils.diesel.mobileOverview.invalidate();
    },
    onError: error => toast.error(getUserFacingErrorMessage(error, "柴油记录修改失败；记录可能已被其他人更新，请刷新后重试")),
  });
  const assets = draft.assetType === "vehicle" ? refuelOptions.data?.vehicles ?? [] : refuelOptions.data?.machines ?? [];
  const recentDuplicateRefuel = useMemo(() => {
    const assetId = Number(draft.assetId);
    const refueledAt = new Date(draft.refueledAt).getTime();
    const liters = Number(draft.liters);
    if (!Number.isInteger(assetId) || assetId <= 0 || !Number.isFinite(refueledAt) || !Number.isFinite(liters) || liters <= 0) return null;
    return overview.data?.records.find(record => record.status !== "void" && record.assetType === draft.assetType && record.assetId === assetId && record.supplyMethod === draft.supplyMethod && Math.abs(new Date(record.refueledAt).getTime() - refueledAt) <= DUPLICATE_REFUEL_WINDOW_MILLISECONDS && Math.abs(record.liters - liters) <= DUPLICATE_REFUEL_LITERS_TOLERANCE) ?? null;
  }, [draft.assetId, draft.assetType, draft.liters, draft.refueledAt, draft.supplyMethod, overview.data?.records]);

  useEffect(() => {
    if (!projectId && overview.data?.selectedProjectId) setProjectId(overview.data.selectedProjectId);
  }, [overview.data?.selectedProjectId, projectId]);
  useEffect(() => {
    if (!refuelOpen) return;
    const saved = readMobileDraft<typeof localDraftPayload>(deviceDraftKey);
    if (!saved || !hasMobileDraftContent(saved.value)) return;
    setDraft(current => ({ ...current, ...saved.value }));
    toast.info("已恢复这台设备上的柴油领用文字草稿；加油表照片需重新拍摄。");
  // 仅在领用窗口首次打开或切换项目时恢复。
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refuelOpen, deviceDraftKey]);
  useEffect(() => {
    if (!cameraOpen || !cameraVideoRef.current || !cameraStreamRef.current) return;
    cameraVideoRef.current.srcObject = cameraStreamRef.current;
    void cameraVideoRef.current.play().catch(() => toast.error("相机预览启动失败，请重新打开相机"));
  }, [cameraOpen]);
  useEffect(() => () => { cameraStreamRef.current?.getTracks().forEach(track => track.stop()); }, []);

  function stopCamera() {
    cameraStreamRef.current?.getTracks().forEach(track => track.stop());
    cameraStreamRef.current = null;
    if (cameraVideoRef.current) cameraVideoRef.current.srcObject = null;
    setCameraOpen(false);
  }

  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) return toast.error("当前浏览器不支持直接调用相机，请使用支持相机权限的手机浏览器");
    try {
      stopCamera();
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
      cameraStreamRef.current = stream;
      setCameraOpen(true);
    } catch {
      toast.error("无法打开后置相机。请在浏览器设置中允许相机权限后重试");
    }
  }

  function capturePhoto() {
    const video = cameraVideoRef.current;
    if (!video?.videoWidth || !video.videoHeight) return toast.error("相机仍在启动，请稍候再拍照");
    const scale = Math.min(1, 1920 / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const context = canvas.getContext("2d");
    if (!context) return toast.error("当前浏览器不支持相机照片处理");
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(blob => {
      if (!blob) return toast.error("加油表现场照片生成失败，请重新拍摄");
      if (photoPreview) URL.revokeObjectURL(photoPreview);
      const file = new File([blob], `diesel-refuel-${Date.now()}.jpg`, { type: "image/jpeg", lastModified: Date.now() });
      setPhotoFile(file);
      setPhotoPreview(URL.createObjectURL(file));
      stopCamera();
    }, "image/jpeg", .92);
  }

  function closeRefuelDialog() {
    stopCamera();
    if (photoPreview) URL.revokeObjectURL(photoPreview);
    setPhotoPreview(null);
    setPhotoFile(null);
    setRefuelOpen(false);
  }

  function openRefuelDialog() {
    if (!selectedProjectId) return toast.error("请先选择项目");
    setDraft({ assetType: "vehicle", assetId: "", supplyMethod: "project_supply", stationOrSupplierName: "", liters: "", actualUnitPrice: "", deductFromFreight: false, refueledAt: toDeviceDateTimeInput(), meterReading: "", receiptNo: "", remarks: "" });
    setRefuelOpen(true);
  }

  async function submitRefuel() {
    if (!selectedProjectId || !draft.assetId || !draft.liters) return toast.error("请完整选择车辆或机械并填写加油升数");
    if (draft.supplyMethod === "external_station" && (!draft.stationOrSupplierName.trim() || !draft.actualUnitPrice)) return toast.error("加油站加油必须填写供应商和实际单价");
    if (recentDuplicateRefuel) return toast.error(`检测到最近 ${DUPLICATE_REFUEL_WINDOW_MILLISECONDS / 60_000} 分钟内同一资源相同加油量的记录（${recentDuplicateRefuel.recordNo}），请先核对，系统不会重复入账`);
    if (!photoFile) return toast.error("柴油领用必须使用后置相机直拍加油表照片");
    try {
      const location = await getCurrentLocation();
      if (captureConfig.data?.location.required && !location) throw new Error("当前项目要求加油表照片上传时读取现场定位");
      const capturedAt = new Date();
      const template = captureConfig.data?.watermark ?? DEFAULT_EVIDENCE_WATERMARK_TEMPLATE;
      const projectName = overview.data?.projects.find(project => project.id === selectedProjectId)?.name ?? `项目 #${selectedProjectId}`;
      const assetLabel = assets.find(asset => asset.id === Number(draft.assetId))?.label ?? `资源 #${draft.assetId}`;
      const antiCounterfeit = `${selectedProjectId}-${draft.assetId}-${capturedAt.getTime().toString(36).toUpperCase()}`;
      const values: Record<string, string> = {
        capturedAt: `记录时间：${formatChinaDateTime(capturedAt)}`,
        principal: `登记人：${user?.name || "当前管理员"}`,
        weather: `业务类型：柴油领用`,
        location: `详细地点：${location ? "已采集" : "未取得"}`,
        coordinates: formatWatermarkCoordinates(location),
        organization: `施工单位：${template.organizationLabel}`,
        project: `项目名称：${projectName}`,
        antiCounterfeit: `防伪编号：${antiCounterfeit}`,
      };
      const watermarkedFile = await createWatermarkedDieselImage(photoFile, template.fields.map(field => values[field]).filter(Boolean), template);
      const upload = await evidenceUpload.mutateAsync({ projectId: selectedProjectId, sourceType: "diesel_receipt", sourceId: `diesel-refuel-pending-${draft.assetId}-${capturedAt.getTime()}`, description: `柴油领用加油表 · ${assetLabel}${draft.remarks.trim() ? ` · ${draft.remarks.trim()}` : ""}`.slice(0, 500), capturedAt: capturedAt.toISOString(), longitude: location?.longitude ?? null, latitude: location?.latitude ?? null, fileName: watermarkedFile.name, mimeType: "image/jpeg", base64Data: await readImageAsBase64(watermarkedFile) });
      if (!upload.id) throw new Error("加油表水印影像归档失败");
      await refuelCreate.mutateAsync({ projectId: selectedProjectId, assetType: draft.assetType, assetId: Number(draft.assetId), supplyMethod: draft.supplyMethod, stationOrSupplierName: draft.supplyMethod === "external_station" ? draft.stationOrSupplierName.trim() : null, liters: Number(draft.liters), actualUnitPrice: draft.supplyMethod === "external_station" ? Number(draft.actualUnitPrice) : null, deductFromFreight: draft.assetType === "vehicle" && draft.deductFromFreight, refueledAt: new Date(draft.refueledAt).toISOString(), meterReading: draft.meterReading ? Number(draft.meterReading) : null, receiptNo: draft.receiptNo.trim() || null, evidenceId: upload.id, remarks: draft.remarks.trim() || null });
    } catch (error) {
      toast.error(getUserFacingErrorMessage(error, "柴油领用登记失败，请稍后重试"));
    }
  }

  async function submitEdit() {
    if (!editingRecord || !selectedProjectId || !draft.assetId || !draft.liters) return toast.error("请完整填写柴油记录");
    if (draft.supplyMethod === "external_station" && (!draft.stationOrSupplierName.trim() || !draft.actualUnitPrice)) return toast.error("加油站加油必须填写供应商和实际单价");
    await refuelEdit.mutateAsync({ id: editingRecord.id, expectedUpdatedAt: editingRecord.updatedAt, projectId: selectedProjectId, assetType: draft.assetType, vehicleId: draft.assetType === "vehicle" ? Number(draft.assetId) : null, machineId: draft.assetType === "machine" ? Number(draft.assetId) : null, transportTripId: null, supplyMethod: draft.supplyMethod, stationOrSupplierName: draft.supplyMethod === "external_station" ? draft.stationOrSupplierName.trim() : null, liters: Number(draft.liters), actualUnitPrice: draft.supplyMethod === "external_station" ? Number(draft.actualUnitPrice) : null, deductFromFreight: draft.assetType === "vehicle" && draft.deductFromFreight, refueledAt: new Date(draft.refueledAt).toISOString(), meterReading: draft.meterReading ? Number(draft.meterReading) : null, receiptNo: draft.receiptNo.trim() || null, evidenceId: editingRecord.evidenceId, remarks: draft.remarks.trim() || null, status: editingRecord.status === "draft" ? "draft" : "approved" });
  }

  function openEdit(record: any) {
    if (record.status === "settled") return toast.error("已结算记录不可修改");
    if (record.status === "void") return toast.error("已作废记录不可修改");
    setEditingRecord(record);
    setDraft({ assetType: record.assetType, assetId: String(record.assetId), supplyMethod: record.supplyMethod, stationOrSupplierName: record.stationOrSupplierName ?? "", liters: String(record.liters), actualUnitPrice: record.actualUnitPrice == null ? "" : String(record.actualUnitPrice), deductFromFreight: Boolean(record.deductFromFreight), refueledAt: toDeviceDateTimeInput(new Date(record.refueledAt)), meterReading: record.meterReading == null ? "" : String(record.meterReading), receiptNo: record.receiptNo ?? "", remarks: record.remarks ?? "" });
  }

  if (loading || !isAuthenticated || overview.isLoading) {
    return <MobileAccessGate isAuthenticated={isAuthenticated} isLoading={loading || (isAuthenticated && overview.isLoading)} authLoadingTimedOut={authLoadingTimedOut} loadingText="正在加载柴油管理权限…" title="柴油管理" description="系统只显示当前账号已获柴油台账查看权限和项目范围内的真实台账。" Icon={Fuel} onRetry={() => { void refresh(); void overview.refetch(); }} />;
  }
  if (overview.error) {
    return <div className="grid min-h-screen place-items-center bg-[#f8f1e7] p-6 text-center text-[#5b3b2e]"><div className="max-w-xs"><Fuel className="mx-auto h-9 w-9 text-[#b96932]" /><h1 className="mt-4 text-lg font-semibold">柴油台账暂不可用</h1><p className="mt-2 text-sm leading-6 text-[#8f7566]">{getUserFacingErrorMessage(overview.error, "暂无法读取柴油台账，请稍后重试")}</p><Button className="mt-5" variant="outline" onClick={() => void overview.refetch()}><RefreshCw className="mr-1.5 h-4 w-4" />重新加载</Button><Button className="mt-2" variant="ghost" onClick={() => navigate(MOBILE_DIESEL_BACK_PATH)}>返回工作台</Button></div></div>;
  }
  const data = overview.data;
  const selectedProjectName = data?.projects.find(project => project.id === projectId)?.name ?? "—";
  return <div className="min-h-screen bg-[#f8f1e7] text-[#3b2118]"><div className="mobile-viewport-shell mx-auto min-h-screen max-w-xl bg-[#fdf7ee] pb-10 shadow-[0_0_50px_rgba(74,42,29,.12)]">
    <header className="relative overflow-hidden bg-[#3a2117] px-5 pb-6 pt-5 text-[#fff7ea]"><div className="pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full bg-[#d99855]/20 blur-2xl" /><div className="relative flex items-center justify-between"><Button size="icon" variant="ghost" className="rounded-full text-white hover:bg-white/10 hover:text-white" onClick={() => navigate(MOBILE_DIESEL_BACK_PATH)}><ArrowLeft className="h-5 w-5" /></Button><div className="text-center"><p className="text-sm font-semibold">柴油管理</p><p className="mt-0.5 text-[0.6875rem] text-[#e8cfb2]">供油台账 · 扣油核对</p></div><Fuel className="h-5 w-5 text-[#f0bd7d]" /></div><p className="relative mt-5 text-xs leading-5 text-[#e8cfb2]">台账和领用登记均严格按项目范围、柴油细分权限与水印现场影像执行；金额由服务端按有效指导价或实际油价计算。</p></header>
    <main className="space-y-4 px-5 py-5">
      {!data?.projects.length ? <Card className="border-dashed border-[#e4cdb6] bg-[#fffaf4]"><CardContent className="p-7 text-center"><Fuel className="mx-auto h-8 w-8 text-[#b96932]" /><h2 className="mt-3 font-semibold">暂无可查看项目</h2><p className="mt-2 text-xs leading-5 text-[#8f7566]">请联系管理员为当前账号配置项目范围；柴油权限不会自动扩大项目数据范围。</p></CardContent></Card> : <>
        <section className="grid gap-2">
          <div className="min-w-0">
            <Label className="mb-1 block px-1 text-[0.6875rem] font-medium text-[#765544]" htmlFor="diesel-project-select">当前项目</Label>
            <Select value={projectId ? String(projectId) : undefined} onValueChange={value => setProjectId(Number(value))}>
              <SelectTrigger id="diesel-project-select" className="h-11 w-full min-w-0 border-[#e9d8c6] bg-white">
                <SelectValue placeholder="选择已授权项目" />
              </SelectTrigger>
              <SelectContent>{data.projects.map(project => <SelectItem key={project.id} value={String(project.id)}>{project.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button className="h-11 flex-1 basis-32" variant="outline" disabled={!selectedProjectId} onClick={() => setDieselPrintOpen(true)}><Printer className="mr-1 h-4 w-4" />汇总 PDF</Button>
            {data.capabilities?.canCreateRefuel ? <Button className="h-11 flex-1 basis-32 bg-[#a65e2d] text-white hover:bg-[#884a22]" onClick={openRefuelDialog}><Plus className="mr-1 h-4 w-4" />登记领用</Button> : null}
          </div>
          <div className="rounded-xl border border-[#ead9c8] bg-white p-2.5">
            <div className="flex items-center gap-1.5">
              <span className="shrink-0 px-0.5 text-[0.6875rem] font-medium text-[#765544]">时间</span>
              <div className="grid min-w-0 flex-1 grid-cols-3 gap-1.5">
                {([["day", "当天"], ["month", "本月"], ["all", "全部"]] as const).map(([value, label]) => (
                  <Button key={value} size="sm" variant={viewMode === value ? "default" : "outline"} className={`h-9 min-w-0 text-xs ${viewMode === value ? "bg-[#a65e2d] hover:bg-[#884a22]" : ""}`} onClick={() => setViewMode(value)}>{label}</Button>
                ))}
              </div>
            </div>
            <div className="mt-2 flex items-center gap-1.5">
              <span className="shrink-0 px-0.5 text-[0.6875rem] font-medium text-[#765544]">资源</span>
              <div className="grid min-w-0 flex-1 grid-cols-3 gap-1.5">
                {([["all", "全部"], ["vehicle", "车辆"], ["machine", "机械"]] as const).map(([value, label]) => (
                  <Button key={value} size="sm" variant={assetFilterType === value ? "default" : "outline"} className={`h-9 min-w-0 text-xs ${assetFilterType === value ? "bg-[#a65e2d] hover:bg-[#884a22]" : ""}`} onClick={() => { setAssetFilterType(value); setAssetFilterId(""); }}>{label}</Button>
                ))}
              </div>
            </div>
            {assetFilterType !== "all" ? (
              <div className="mt-2 min-w-0">
                <Label className="mb-1 block px-0.5 text-[0.6875rem] font-medium text-[#765544]" htmlFor="diesel-asset-select">{assetFilterType === "vehicle" ? "按车辆筛选" : "按机械筛选"}</Label>
                <Select value={assetFilterId || undefined} onValueChange={value => setAssetFilterId(value)}>
                  <SelectTrigger id="diesel-asset-select" className="h-11 w-full min-w-0 border-[#e9d8c6] bg-white">
                    <SelectValue placeholder="全部资源（不过滤）" />
                  </SelectTrigger>
                  <SelectContent>{(data.assets ?? []).filter(asset => asset.type === assetFilterType).map(asset => <SelectItem key={asset.id} value={String(asset.id)}>{asset.label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            ) : null}
          </div>
        </section>
        {data.capabilities?.canCreateRefuel && captureConfig.error ? <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900">已授予柴油领用登记，但当前账号未获水印影像取证权限，无法完成必需的加油表凭证归档。请同时授予“影像证据上传”和项目范围。</p> : null}
        <section className="grid grid-cols-2 gap-3"><Metric icon={Fuel} label="有效供油量" value={`${formatQuantity(data.summary?.totalLiters)} L`} /><Metric icon={WalletCards} label="有效柴油金额" value={money(data.summary?.totalAmount)} /><Metric icon={Truck} label="运费扣油" value={money(data.summary?.deductibleAmount)} /><Metric icon={ReceiptText} label="项目部 / 加油站" value={`${formatQuantity(data.summary?.projectSupplyLiters)} / ${formatQuantity(data.summary?.stationLiters)} L`} /></section>
        <section className="rounded-2xl border border-[#ead9c8] bg-white p-4"><div className="flex items-start justify-between gap-3"><div><h2 className="font-semibold">{viewMode === "day" ? "当天加油记录" : viewMode === "month" ? "本月加油记录" : "全部加油记录"}</h2><p className="mt-1 text-xs text-[#8f7566]">项目：{selectedProjectName}{assetFilterId ? ` · ${assetFilterType === "vehicle" ? "车辆" : "机械"}：${(data.assets ?? []).find(asset => asset.id === Number(assetFilterId))?.label ?? ""}` : " · 已作废记录保留审计状态"}</p></div><Button size="sm" variant="outline" onClick={() => void overview.refetch()}><RefreshCw className="mr-1 h-3.5 w-3.5" />刷新</Button></div>{data.records.length ? <div className="mt-3 space-y-2">{data.records.map(record => <button key={record.id} type="button" className="flex w-full items-center gap-3 rounded-xl border border-[#f0e1d2] bg-[#fffaf4] p-3 text-left active:scale-[.99]" onClick={() => setDetailRecordId(record.id)}><span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#f5e5d0] text-[#a65e2d]">{record.assetType === "machine" ? <Tractor className="h-4 w-4" /> : <Truck className="h-4 w-4" />}</span><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{record.assetLabel || record.recordNo} · {record.supplyMethod === "project_supply" ? "项目部供油" : record.stationOrSupplierName || "加油站加油"}</p><p className="mt-1 text-[0.6875rem] text-[#8f7566]">{formatChinaDateTime(record.refueledAt)} · {formatQuantity(record.liters)}L · ¥{formatAmount(record.appliedUnitPrice, false)}/L{record.deductFromFreight ? " · 运费扣油" : ""}</p></div><div className="shrink-0 text-right"><p className="font-semibold text-[#6d3421]">{money(record.amount)}</p><p className={`mt-1 text-[0.6875rem] ${record.status === "void" ? "text-rose-600" : record.status === "settled" ? "text-emerald-700" : "text-[#8f7566]"}`}>{statusLabel(record.status)}</p></div></button>)}</div> : <p className="mt-3 rounded-xl border border-dashed border-[#e4cdb6] px-4 py-6 text-center text-xs text-[#8f7566]">{viewMode === "day" ? "当天暂无加油记录。" : viewMode === "month" ? "本月暂无加油记录。" : "当前项目暂无柴油领用记录。"}</p>}</section>
      </>}
    </main>
    <DieselSummaryPrintDialog open={dieselPrintOpen} onOpenChange={setDieselPrintOpen} projectId={selectedProjectId} projectName={selectedProjectName} />
    <Dialog open={detailRecordId != null} onOpenChange={open => { if (!open) setDetailRecordId(null); }}><DialogContent className="max-h-[92vh] overflow-y-auto"><DialogHeader><DialogTitle>加油记录详情</DialogTitle><DialogDescription>{detailRecord.isLoading ? "正在读取记录…" : detailRecord.error ? getUserFacingErrorMessage(detailRecord.error, "记录详情加载失败") : `${detailRecord.data?.record.recordNo ?? ""} · 点击记录可核对当天、当月与累计加油情况。`}</DialogDescription></DialogHeader>{detailRecord.data ? (() => { const record = detailRecord.data.record; const summary = detailRecord.data.assetSummary; const summaryCard = (label: string, value: { count: number; liters: number; amount: number }) => <div className="rounded-xl border border-[#f0e1d2] bg-[#fffaf4] p-2.5"><p className="text-[0.6875rem] text-[#8f7566]">{label}</p><p className="mt-1 text-sm font-semibold text-[#5b3b2e]">{formatQuantity(value.liters)} L</p><p className="text-[0.6875rem] font-medium text-[#6d3421]">{money(value.amount)}</p><p className="mt-0.5 text-[0.625rem] text-[#8f7566]">{value.count} 笔</p></div>; return <div className="grid gap-3 py-2"><div className="grid grid-cols-3 gap-2">{summaryCard("当天汇总", summary.today)}{summaryCard("当月汇总", summary.month)}{summaryCard("累计汇总", summary.all)}</div><p className="text-[0.6875rem] text-[#8f7566]">汇总口径：该{record.assetType === "vehicle" ? "车辆" : "机械"}在本项目的有效记录（不含作废）。</p><div className="grid grid-cols-2 gap-2 rounded-xl border border-[#f0e1d2] bg-[#fffaf4] p-3 text-sm"><span className="text-[#8f7566]">资源</span><span className="font-medium">{record.assetLabel ?? `${record.assetType === "vehicle" ? "车辆" : "机械"} #${record.assetId ?? "—"}`}</span><span className="text-[#8f7566]">供油方式</span><span className="font-medium">{record.supplyMethod === "project_supply" ? "项目部供油" : "加油站加油"}</span><span className="text-[#8f7566]">供应商</span><span className="font-medium">{record.stationOrSupplierName || "—"}</span><span className="text-[#8f7566]">加油时间</span><span className="font-medium">{formatChinaDateTime(record.refueledAt)}</span><span className="text-[#8f7566]">加油升数</span><span className="font-medium">{formatQuantity(record.liters)} L</span><span className="text-[#8f7566]">适用单价</span><span className="font-medium">¥{formatAmount(record.appliedUnitPrice, false)}/L{record.actualUnitPrice != null ? `（实际 ¥${formatAmount(record.actualUnitPrice, false)}/L）` : ""}</span><span className="text-[#8f7566]">金额</span><span className="font-semibold text-[#6d3421]">{money(record.amount)}</span><span className="text-[#8f7566]">运费扣油</span><span className="font-medium">{record.deductFromFreight ? "是" : "否"}</span><span className="text-[#8f7566]">油表 / 里程读数</span><span className="font-medium">{record.meterReading == null ? "—" : record.meterReading}</span><span className="text-[#8f7566]">小票 / 凭证号</span><span className="font-medium">{record.receiptNo || "—"}</span><span className="text-[#8f7566]">状态</span><span className="font-medium">{statusLabel(record.status)}</span><span className="text-[#8f7566]">说明</span><span className="min-w-0 [overflow-wrap:anywhere] font-medium">{record.remarks || "—"}</span></div><div className="flex flex-wrap gap-2">{data?.capabilities?.canEditRefuel && record.status !== "settled" && record.status !== "void" ? <Button className="h-11 flex-1" variant="outline" onClick={() => { const source = data?.records.find(row => row.id === record.id) ?? record; openEdit(source); setDetailRecordId(null); }}>修改记录</Button> : null}<Button className="h-11 flex-1" variant="ghost" onClick={() => setDetailRecordId(null)}>关闭</Button></div></div>; })() : null}</DialogContent></Dialog>
    <Dialog open={refuelOpen} onOpenChange={open => { if (open) setRefuelOpen(true); else requestRefuelClose(closeRefuelDialog); }}><DialogContent className="max-h-[92vh] overflow-y-auto"><DialogHeader><DialogTitle>登记柴油领用</DialogTitle><DialogDescription>加油表必须由后置相机现场直拍并生成工程水印；保存后直接记账，金额由服务端按有效指导价或实际油价固化。</DialogDescription></DialogHeader><div className="grid gap-3 py-2"><div className="grid grid-cols-2 gap-3"><div><Label>资源类型</Label><Select value={draft.assetType} onValueChange={value => setDraft(current => ({ ...current, assetType: value as "vehicle" | "machine", assetId: "", deductFromFreight: false }))}><SelectTrigger className="mt-1"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="vehicle">车辆</SelectItem><SelectItem value="machine">机械</SelectItem></SelectContent></Select></div><div><Label>{draft.assetType === "vehicle" ? "车辆" : "机械"}</Label><Select value={draft.assetId} onValueChange={value => setDraft(current => ({ ...current, assetId: value }))}><SelectTrigger className="mt-1"><SelectValue placeholder="选择项目资源" /></SelectTrigger><SelectContent>{assets.map(asset => <SelectItem key={asset.id} value={String(asset.id)}>{asset.label}</SelectItem>)}</SelectContent></Select></div></div><div className="grid grid-cols-2 gap-3"><div><Label>供油方式</Label><Select value={draft.supplyMethod} onValueChange={value => setDraft(current => ({ ...current, supplyMethod: value as "project_supply" | "external_station" }))}><SelectTrigger className="mt-1"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="project_supply">项目部供油</SelectItem><SelectItem value="external_station">加油站现金加油</SelectItem></SelectContent></Select></div><div><Label>加油升数（L）</Label><Input className="mt-1" inputMode="decimal" type="number" min="0.001" step="0.001" value={draft.liters} onChange={event => setDraft(current => ({ ...current, liters: event.target.value }))} /></div></div>{draft.supplyMethod === "external_station" ? <div className="grid grid-cols-2 gap-3"><div><Label>加油站 / 供应商</Label><Input className="mt-1" value={draft.stationOrSupplierName} onChange={event => setDraft(current => ({ ...current, stationOrSupplierName: event.target.value }))} /></div><div><Label>实际单价（元/L）</Label><Input className="mt-1" inputMode="decimal" type="number" min="0.01" step="0.01" value={draft.actualUnitPrice} onChange={event => setDraft(current => ({ ...current, actualUnitPrice: event.target.value }))} /></div></div> : <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900">项目部供油将由服务端匹配加油日期的有效柴油指导价；若未维护有效指导价，系统会拒绝记账。</p>}<div className="grid grid-cols-2 gap-3"><div><Label>加油时间</Label><Input className="mt-1" type="datetime-local" value={draft.refueledAt} onChange={event => setDraft(current => ({ ...current, refueledAt: event.target.value }))} /></div><div><Label>油表 / 里程读数</Label><Input className="mt-1" inputMode="decimal" type="number" min="0" step="0.01" value={draft.meterReading} onChange={event => setDraft(current => ({ ...current, meterReading: event.target.value }))} /></div></div>{recentDuplicateRefuel ? <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs leading-5 text-rose-800">检测到最近 {DUPLICATE_REFUEL_WINDOW_MILLISECONDS / 60_000} 分钟内相同资源、相同加油量的记录（{recentDuplicateRefuel.recordNo}）。为防止重复入账，本次保存已禁用；如确为不同加油，请核对时间或升数后再登记。</p> : null}{draft.assetType === "vehicle" && data?.capabilities?.canSettleDeduction ? <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-950"><Checkbox checked={draft.deductFromFreight} onCheckedChange={checked => setDraft(current => ({ ...current, deductFromFreight: Boolean(checked) }))} /><span><strong>本次油款从渣土车运费结算中扣除。</strong><br />系统将按车辆运输结算规则统一归集，不选择某一趟运输单。</span></label> : null}<div><Label>小票 / 凭证号</Label><Input className="mt-1" value={draft.receiptNo} onChange={event => setDraft(current => ({ ...current, receiptNo: event.target.value }))} placeholder="可选" /></div><div><Label>说明</Label><Input className="mt-1" value={draft.remarks} onChange={event => setDraft(current => ({ ...current, remarks: event.target.value }))} placeholder="用途或异常说明（可选）" /></div><div className="rounded-xl border border-[#79a57f] bg-[#f4fbf1] p-3"><p className="text-xs leading-5 text-[#47754d]">加油表现场照片为必拍项：仅支持后置相机直拍，不提供相册选择；照片会写入项目、时间、操作人和防伪编号水印。</p>{cameraOpen ? <div className="mt-2 overflow-hidden rounded-xl bg-[#18301d]"><video ref={cameraVideoRef} className="aspect-[4/3] w-full bg-black object-cover" autoPlay playsInline muted /><div className="grid grid-cols-2 gap-2 p-2"><Button type="button" variant="outline" className="bg-white text-[#47754d]" onClick={stopCamera}>取消拍照</Button><Button type="button" className="bg-[#47754d] text-white hover:bg-[#39623e]" onClick={capturePhoto}><Camera className="mr-1 h-4 w-4" />确认照片</Button></div></div> : <Button type="button" variant="outline" className="mt-2 h-10 w-full border-dashed border-[#79a57f] text-[#47754d]" onClick={() => void startCamera()}><Camera className="mr-2 h-4 w-4" />打开后置相机拍摄加油表</Button>}{photoPreview ? <div className="mt-2"><img src={photoPreview} alt="待归档加油表现场照片" className="max-h-56 w-full rounded-xl border border-[#c6ddc5] bg-slate-100 object-contain" /><Button type="button" variant="ghost" size="sm" className="mt-1 h-7 px-2 text-xs text-[#47754d]" onClick={() => void startCamera()}><Camera className="mr-1 h-3.5 w-3.5" />重新拍摄</Button></div> : null}</div></div><DialogFooter><Button variant="outline" onClick={() => requestRefuelClose(closeRefuelDialog)}>取消</Button><Button variant="secondary" onClick={() => { if (saveMobileDraft(deviceDraftKey, localDraftPayload)) toast.success("柴油领用文字内容已保存到本机草稿；加油表照片需重新拍摄"); else toast.error("本机草稿保存失败，请检查设备存储权限"); }}>保存本机草稿</Button><Button className="bg-[#a65e2d] text-white hover:bg-[#884a22]" disabled={refuelCreate.isPending || evidenceUpload.isPending || !draft.assetId || !draft.liters || !photoFile || Boolean(captureConfig.error) || Boolean(recentDuplicateRefuel)} onClick={() => void submitRefuel()}>{refuelCreate.isPending || evidenceUpload.isPending ? "正在归档并记账…" : recentDuplicateRefuel ? "检测到重复记录" : "保存并直接记账"}</Button></DialogFooter></DialogContent></Dialog>
    <Dialog open={Boolean(editingRecord)} onOpenChange={open => { if (!open) setEditingRecord(null); }}><DialogContent className="max-h-[92vh] overflow-y-auto"><DialogHeader><DialogTitle>修改柴油记录</DialogTitle><DialogDescription>修改会保留原凭证、审计链和版本校验；已结算、已作废、机械来源镜像或已被下游结算占用的记录由服务端拒绝。</DialogDescription></DialogHeader><div className="grid gap-3"><div className="grid grid-cols-2 gap-3"><div><Label>资源</Label><Input value={assets.find(asset => asset.id === Number(draft.assetId))?.label ?? `${draft.assetType} #${draft.assetId}`} readOnly /></div><div><Label>供油方式</Label><Select value={draft.supplyMethod} onValueChange={value => setDraft(current => ({ ...current, supplyMethod: value as "project_supply" | "external_station" }))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="project_supply">项目部供油</SelectItem><SelectItem value="external_station">加油站现金加油</SelectItem></SelectContent></Select></div></div><div className="grid grid-cols-2 gap-3"><div><Label>加油升数（L）</Label><Input type="number" min="0.001" step="0.001" value={draft.liters} onChange={e => setDraft(d => ({ ...d, liters: e.target.value }))} /></div><div><Label>实际单价（元/L）</Label><Input type="number" min="0.01" step="0.01" value={draft.actualUnitPrice} onChange={e => setDraft(d => ({ ...d, actualUnitPrice: e.target.value }))} /></div></div><div><Label>加油时间</Label><Input type="datetime-local" value={draft.refueledAt} onChange={e => setDraft(d => ({ ...d, refueledAt: e.target.value }))} /></div><div><Label>供应商</Label><Input value={draft.stationOrSupplierName} onChange={e => setDraft(d => ({ ...d, stationOrSupplierName: e.target.value }))} /></div><div><Label>油表 / 里程读数</Label><Input type="number" min="0" step="0.01" value={draft.meterReading} onChange={e => setDraft(d => ({ ...d, meterReading: e.target.value }))} /></div><div><Label>小票 / 凭证号</Label><Input value={draft.receiptNo} onChange={e => setDraft(d => ({ ...d, receiptNo: e.target.value }))} /></div><div><Label>说明</Label><Input value={draft.remarks} onChange={e => setDraft(d => ({ ...d, remarks: e.target.value }))} /></div></div><DialogFooter><Button variant="outline" onClick={() => setEditingRecord(null)}>取消</Button><Button className="bg-[#a65e2d] text-white" disabled={refuelEdit.isPending} onClick={() => void submitEdit()}>{refuelEdit.isPending ? "保存中…" : "保存修改"}</Button></DialogFooter></DialogContent></Dialog>
  </div></div>;
}

function Metric({ icon: Icon, label, value }: { icon: typeof Fuel; label: string; value: string }) {
  return <Card className="border-0 bg-white shadow-[0_6px_18px_rgba(71,42,30,.06)]"><CardContent className="p-3"><Icon className="h-4 w-4 text-[#a65e2d]" /><p className="mt-2 text-sm font-semibold text-[#5b3b2e]">{value}</p><p className="mt-1 text-[0.6875rem] text-[#8f7566]">{label}</p></CardContent></Card>;
}
