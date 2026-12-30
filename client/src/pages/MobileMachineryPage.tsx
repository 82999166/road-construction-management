import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StoredDocumentNumber } from "@/components/StoredDocumentNumber";
import { useGuardedMachineCost } from "@/components/MachineCostDuplicateConfirmation";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { MobileAccessGate } from "@/components/MobileAccessGate";
import { PersonnelResourceSelect } from "@/components/PersonnelResourceSelect";
import { MachinerySummaryPrintDialog } from "@/components/MachinerySummaryPrintDialog";
import { escapePrintHtml, openA4LandscapePrintDocument } from "@/lib/a4Print";
import {
  formatChinaDate,
  formatChinaDateTime,
  toDeviceDateInput,
  toDeviceDateTimeInput,
} from "@/lib/businessTime";
import {
  clearMobileDraft,
  hasMobileDraftContent,
  readMobileDraft,
  saveMobileDraft,
} from "@/lib/mobileDraftStorage";
import { trpc } from "@/lib/trpc";
import { getUserFacingErrorMessage } from "@/lib/userFacingError";
import { useManagementPermissions } from "@/hooks/useManagementPermissions";
import {
  useMobileFormProtection,
  useMobileSafeNavigate,
} from "@/contexts/MobileFormProtectionContext";
import {
  ArrowLeft,
  CalendarRange,
  Camera,
  CircleHelp,
  Cog,
  FileClock,
  Fuel,
  HardHat,
  LayoutDashboard,
  Pencil,
  Plus,
  Printer,
  ReceiptText,
  Settings2,
  UserRound,
  Wrench,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import MachineryOvertimeLedger from "@/components/MachineryOvertimeLedger";
import MachineryCostWorkspace from "@/components/MachineryCostWorkspace";
import { MachineFinanceCharts } from "@/components/MachineFinanceCharts";
import MachineLeaseStatusDialog from "@/components/MachineLeaseStatusDialog";
import MachineCostEditDialog, { type MachineCostEditTarget } from "@/components/MachineCostEditDialog";
import { BusinessWorkspaceNavigation } from "@/components/BusinessWorkspaceNavigation";
import { MACHINERY_DETAIL_TABS, MACHINERY_WORKSPACE_TABS, machineryStatus, type MachineryDetailTab } from "@/lib/machineryWorkspace";
import { toast } from "sonner";
import { formatAmount, formatQuantity } from "@shared/numberFormat";
import { useAuth } from "../_core/hooks/useAuth";
import {
  DEFAULT_EVIDENCE_WATERMARK_TEMPLATE,
  type EvidenceWatermarkTemplate,
} from "../../../shared/watermarkTemplate";

/** 将移动端本地日期转换为不带时区的业务日期文本。 */
function getTodayText() {
  return toDeviceDateInput();
}

/** 月度结算筛选统一使用自然月，避免使用浏览器本地日期造成月末跨日。 */
function getCurrentPeriod() {
  return getTodayText().slice(0, 7);
}

/** 金额显示兼容后端 decimal 字段序列化后的字符串。 */
function formatMoney(value: string | number | null | undefined) {
  return `¥${formatAmount(value)}`;
}

function formatQuantityValue(value: string | number | null | undefined) {
  return formatQuantity(value);
}

function readImageAsBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("费用照片读取失败"));
    reader.onload = () =>
      resolve(String(reader.result).replace(/^data:[^;]+;base64,/, ""));
    reader.readAsDataURL(file);
  });
}

/** 费用照片在浏览器端写入统一工程水印，原始图片不会直接进入业务档案。 */
function createWatermarkedCostImage(
  file: File,
  watermarkLines: string[],
  template: EvidenceWatermarkTemplate
) {
  return new Promise<File>((resolve, reject) => {
    const image = new Image();
    const objectUrl = URL.createObjectURL(file);
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("费用水印照片生成失败"));
    };
    image.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("当前浏览器不支持费用水印绘制");
        context.drawImage(image, 0, 0);
        const fontSize = Math.max(
          15,
          Math.round(Math.min(canvas.width, canvas.height) / 34)
        );
        const lineHeight = Math.round(fontSize * 1.46);
        const padding = Math.round(fontSize * 0.72);
        const lines = watermarkLines.filter(Boolean).slice(0, 8);
        context.font = `600 ${fontSize}px sans-serif`;
        const textWidth = Math.min(
          canvas.width - padding * 2,
          Math.max(
            ...lines.map(line => context.measureText(line).width),
            canvas.width * 0.42
          )
        );
        const headerHeight = Math.round(lineHeight * 1.35);
        const footerHeight = Math.round(lineHeight * 1.1);
        const boxHeight =
          headerHeight + lines.length * lineHeight + footerHeight + padding * 2;
        const boxY = canvas.height - boxHeight - padding;
        context.fillStyle = "rgba(255,255,255,.88)";
        context.fillRect(padding, boxY, textWidth + padding * 2, boxHeight);
        context.fillStyle = "rgba(33,119,211,.9)";
        context.fillRect(
          padding,
          boxY,
          textWidth + padding * 2,
          headerHeight + padding
        );
        context.fillStyle = "#fff";
        context.font = `700 ${Math.round(fontSize * 1.08)}px sans-serif`;
        context.fillText(
          template.title,
          padding * 2,
          boxY + Math.round(padding * 0.55)
        );
        context.fillStyle = "#26333d";
        context.font = `600 ${fontSize}px sans-serif`;
        context.textBaseline = "top";
        lines.forEach((line, index) =>
          context.fillText(
            line,
            padding * 2,
            boxY + headerHeight + padding + index * lineHeight
          )
        );
        context.fillStyle = "rgba(33,119,211,.92)";
        context.fillRect(
          padding,
          boxY + boxHeight - footerHeight - padding,
          textWidth + padding * 2,
          footerHeight + padding
        );
        context.fillStyle = "#fff";
        context.font = `600 ${Math.round(fontSize * 0.78)}px sans-serif`;
        context.fillText(
          template.footerLabel,
          padding * 2,
          boxY + boxHeight - footerHeight - Math.round(padding * 0.1)
        );
        canvas.toBlob(
          blob => {
            URL.revokeObjectURL(objectUrl);
            if (!blob) return reject(new Error("费用水印照片生成失败"));
            resolve(
              new File(
                [blob],
                `${file.name.replace(/\.(jpe?g|png)$/i, "") || "machine-cost"}-watermark.jpg`,
                { type: "image/jpeg", lastModified: Date.now() }
              )
            );
          },
          "image/jpeg",
          0.9
        );
      } catch (error) {
        URL.revokeObjectURL(objectUrl);
        reject(
          error instanceof Error ? error : new Error("费用水印照片生成失败")
        );
      }
    };
    image.src = objectUrl;
  });
}

function getCurrentLocation() {
  return new Promise<{ latitude: number; longitude: number } | null>(
    resolve => {
      if (!navigator.geolocation) return resolve(null);
      navigator.geolocation.getCurrentPosition(
        position =>
          resolve({
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
          }),
        () => resolve(null),
        { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 }
      );
    }
  );
}

/** 机械状态使用高对比度暖工业色，保证现场强光环境下仍容易区分。 */
function getMachineStatus(
  status: "idle" | "working" | "repairing" | "offsite" | "retired"
) {
  const dictionary = {
    idle: { label: "待命", className: "bg-[#f7ead8] text-[#94582d]" },
    working: { label: "作业中", className: "bg-[#e6f1e4] text-[#47754d]" },
    repairing: { label: "维修中", className: "bg-[#f8e4dd] text-[#a34b3a]" },
    offsite: { label: "场外", className: "bg-[#e6eef2] text-[#4d6f82]" },
    retired: { label: "已退场", className: "bg-[#eee8e2] text-[#806e60]" },
  } as const;
  return dictionary[status];
}

/** 机械成本状态在移动端明确区分录入、审核、结算与作废。 */
function getCostStatus(status: "draft" | "approved" | "settled" | "void") {
  const dictionary = {
    draft: { label: "待审核", className: "bg-[#f8ead8] text-[#94603a]" },
    approved: { label: "已审核", className: "bg-[#e7f1e5] text-[#47754d]" },
    settled: { label: "已结算", className: "bg-[#e2f0ed] text-[#3e746a]" },
    void: { label: "已作废", className: "bg-[#eee8e2] text-[#857365]" },
  } as const;
  return dictionary[status];
}

/** 会计月度明细需显式展示送审链路，避免将财务审核与普通成本审核混淆。 */
function getMonthlyStatementStatus(
  status: "draft" | "submitted" | "approved" | "settled" | "void"
) {
  const dictionary = {
    draft: { label: "草稿", className: "bg-[#f8ead8] text-[#94603a]" },
    submitted: {
      label: "待会计审核",
      className: "bg-[#e6eef2] text-[#4d6f82]",
    },
    approved: { label: "已审核", className: "bg-[#e7f1e5] text-[#47754d]" },
    settled: { label: "已结算", className: "bg-[#e2f0ed] text-[#3e746a]" },
    void: { label: "已作废", className: "bg-[#eee8e2] text-[#857365]" },
  } as const;
  return dictionary[status];
}

/** 机械付款仅在PC财务台账办理；手机端只显示状态和付款日期，避免现场端误操作。 */
function getMachinePaymentStatus(
  status: "draft" | "submitted" | "approved" | "partial" | "paid" | "void"
) {
  const dictionary = {
    draft: { label: "付款草稿", className: "bg-[#f8ead8] text-[#94603a]" },
    submitted: {
      label: "待会计审核",
      className: "bg-[#e6eef2] text-[#4d6f82]",
    },
    approved: { label: "待付款", className: "bg-[#fff0cf] text-[#95621f]" },
    partial: { label: "部分付款", className: "bg-[#fff0cf] text-[#95621f]" },
    paid: { label: "已付款", className: "bg-[#e2f0ed] text-[#3e746a]" },
    void: { label: "已作废", className: "bg-[#eee8e2] text-[#857365]" },
  } as const;
  return dictionary[status];
}

/** 新建机械的表单默认值集中维护，避免表单字段与服务端契约漂移。 */
const EMPTY_MACHINE_DRAFT = {
  code: "",
  name: "",
  model: "",
  ownership: "owned" as "owned" | "leased",
  supplierName: "",
  plateOrAssetNo: "",
  operatorPersonId: "",
  operatorUserId: "",
  driverName: "",
  driverPhone: "",
  status: "idle" as "idle" | "working" | "repairing" | "offsite" | "retired",
  leaseBillingType: "monthly" as "monthly" | "daily" | "hourly" | "shift",
  leaseRate: "",
  leaseStartDate: "",
  leaseEndDate: "",
};

const EMPTY_DAILY_OPERATION_DRAFT = {
  occurredOn: getTodayText(),
  overtimeHours: "0",
  overtimeHourlyRate: "",
  remarks: "",
};

/**
 * 机械管理移动端页面。
 * 页面仅负责业务录入体验，项目范围、金额计算、状态机和最终权限均在服务端强制执行。
 */
export default function MobileMachineryPage() {
  const { user, isAuthenticated, loading, authLoadingTimedOut, refresh } =
    useAuth();
  const navigate = useMobileSafeNavigate();
  const utils = trpc.useUtils();
  const { isSuperAdmin } = useManagementPermissions();
  const mobileWorkbench = trpc.mobile.workbench.useQuery(undefined, {
    enabled: isAuthenticated,
    retry: false,
  });
  const canManageMachinery =
    isSuperAdmin ||
    Boolean(
      mobileWorkbench.data?.menus.some(menu => menu.code === "MACHINERY")
    );
  const [projectId, setProjectId] = useState<number | undefined>();
  const [machineId, setMachineId] = useState<number | undefined>();
  const [period, setPeriod] = useState(getCurrentPeriod);
  const [activeTab, setActiveTab] = useState("archives");
  const [machineDialogOpen, setMachineDialogOpen] = useState(false);
  const [contactDialogOpen, setContactDialogOpen] = useState(false);
  const [ruleDialogOpen, setRuleDialogOpen] = useState(false);
  const [costDialogOpen, setCostDialogOpen] = useState(false);
  const [leaseMachine, setLeaseMachine] = useState<{
    id: number;
    name: string;
  } | null>(null);
  const [costEditTarget, setCostEditTarget] = useState<MachineCostEditTarget | null>(null);
  useEffect(() => { setCostEditTarget(null); }, [projectId, machineId, period, activeTab]);
  const [costHistoryMachineId, setCostHistoryMachineId] = useState<
    number | null
  >(null);
  const [statementDialogOpen, setStatementDialogOpen] = useState(false);
  const [dailyOperationDialogOpen, setDailyOperationDialogOpen] =
    useState(false);
  const [machineryPrintOpen, setMachineryPrintOpen] = useState(false);
  const [editingMachineId, setEditingMachineId] = useState<number | null>(null);
  const [machineDraft, setMachineDraft] = useState(EMPTY_MACHINE_DRAFT);
  const [ruleDraft, setRuleDraft] = useState({
    billingType: "monthly" as "monthly" | "daily" | "hourly" | "shift",
    rate: "",
    overtimeHourlyRate: "0",
    effectiveFrom: getTodayText(),
    effectiveTo: "",
    status: "active" as "active" | "disabled",
  });
  const [costDraft, setCostDraft] = useState({
    costType: "fuel" as
      | "fuel"
      | "repair"
      | "overtime"
      | "mobilization"
      | "other",
    costName: "",
    quantity: "",
    unitPrice: "",
    occurredAt: toDeviceDateTimeInput(),
    remarks: "",
  });
  const [costPhotoFile, setCostPhotoFile] = useState<File | null>(null);
  const [costPhotoPreview, setCostPhotoPreview] = useState<string | null>(null);
  const [costCameraOpen, setCostCameraOpen] = useState(false);
  const costCameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const costCameraStreamRef = useRef<MediaStream | null>(null);
  const [statementDraft, setStatementDraft] = useState({
    driverUserId: "",
    machineWorkDays: "0",
    machineOvertimeHours: "0",
    driverMonthlyWage: "0",
    driverWorkDays: "0",
    driverOvertimeHours: "0",
    signatureName: "",
    remarks: "",
  });
  const [leaseUsageUnits, setLeaseUsageUnits] = useState("1");
  const [detailMachineId, setDetailMachineId] = useState<number | null>(null);
  const [detailTab, setDetailTab] = useState<MachineryDetailTab>("basic");
  const [dailyOperationDraft, setDailyOperationDraft] = useState(
    EMPTY_DAILY_OPERATION_DRAFT
  );

  const costDraftKey = `machinery-cost:${projectId ?? "pending"}:${machineId ?? "pending"}`;
  const dailyOperationDraftKey = `machinery-overtime:${projectId ?? "pending"}:${machineId ?? "pending"}`;
  const costLocalDraft = useMemo(
    () => ({
      costType: costDraft.costType,
      costName: costDraft.costName,
      quantity: costDraft.quantity,
      unitPrice: costDraft.unitPrice,
      occurredAt: costDraft.occurredAt,
      remarks: costDraft.remarks,
    }),
    [costDraft]
  );
  const dailyOperationLocalDraft = useMemo(
    () => ({ ...dailyOperationDraft }),
    [dailyOperationDraft]
  );
  const costDraftDirty =
    costDialogOpen &&
    (hasMobileDraftContent(costLocalDraft, ["costType", "occurredAt"]) ||
      Boolean(costPhotoFile));
  const dailyOperationDraftDirty =
    dailyOperationDialogOpen &&
    (hasMobileDraftContent(dailyOperationLocalDraft, [
      "occurredOn",
      "overtimeHours",
    ]) ||
      dailyOperationDraft.overtimeHours !== "0");

  function resetCostForm() {
    stopCostCamera();
    if (costPhotoPreview) URL.revokeObjectURL(costPhotoPreview);
    setCostPhotoPreview(null);
    setCostPhotoFile(null);
    setCostDraft({
      costType: "fuel",
      costName: "",
      quantity: "",
      unitPrice: "",
      occurredAt: toDeviceDateTimeInput(),
      remarks: "",
    });
    setCostDialogOpen(false);
  }

  function resetDailyOperationForm() {
    setDailyOperationDraft({
      ...EMPTY_DAILY_OPERATION_DRAFT,
      occurredOn: getTodayText(),
      overtimeHourlyRate: "",
    });
    setDailyOperationDialogOpen(false);
  }

  const { requestClose: requestCostClose } = useMobileFormProtection({
    id: "machinery-cost-form",
    label: costPhotoFile ? "机械费用（已拍照片需重新拍摄）" : "机械费用",
    isDirty: costDraftDirty,
    saveDraft: () => {
      if (!saveMobileDraft(costDraftKey, costLocalDraft))
        throw new Error("本机草稿保存失败");
      toast.success(
        "机械费用文字内容已保存到本机草稿；照片不会保存在设备草稿中"
      );
    },
    discard: () => {
      clearMobileDraft(costDraftKey);
      resetCostForm();
    },
  });
  const { requestClose: requestDailyOperationClose } = useMobileFormProtection({
    id: "machinery-overtime-form",
    label: "机械加班登记",
    isDirty: dailyOperationDraftDirty,
    saveDraft: () => {
      if (!saveMobileDraft(dailyOperationDraftKey, dailyOperationLocalDraft))
        throw new Error("本机草稿保存失败");
      toast.success("机械加班内容已保存到本机草稿，尚未提交审核");
    },
    discard: () => {
      clearMobileDraft(dailyOperationDraftKey);
      resetDailyOperationForm();
    },
  });

  const projectOptions = trpc.machinery.projectOptions.useQuery(undefined, {
    enabled: isAuthenticated,
    retry: false,
  });
  /** 首次获得授权项目时自动选中第一项，切换项目时重置当前机械避免跨项目查询。 */
  useEffect(() => {
    if (!projectId && projectOptions.data?.length)
      setProjectId(projectOptions.data[0].id);
  }, [projectId, projectOptions.data]);
  const selectedProjectId = projectId ?? 0;
  const mechanicalFormOpen =
    machineDialogOpen ||
    contactDialogOpen ||
    ruleDialogOpen ||
    costDialogOpen ||
    statementDialogOpen ||
    dailyOperationDialogOpen;
  const mechanicalFormScope = useRef<{
    projectId: number;
    machineId?: number;
  } | null>(null);
  useEffect(() => {
    if (!mechanicalFormOpen) mechanicalFormScope.current = null;
    else if (!mechanicalFormScope.current)
      mechanicalFormScope.current = { projectId: selectedProjectId, machineId };
  }, [mechanicalFormOpen, selectedProjectId, machineId]);
  function assertMechanicalFormScope() {
    const scope = mechanicalFormScope.current;
    if (
      scope &&
      (scope.projectId !== selectedProjectId ||
        (scope.machineId && scope.machineId !== machineId))
    ) {
      toast.error("机械项目或设备已变更，请关闭原表单后重新录入");
      return false;
    }
    return true;
  }
  // 原费用/加班保留三选项本机草稿保护；其余原表单使用关闭确认，拒绝后保留输入。
  function confirmMechanicalClose(
    open: boolean,
    setOpen: (value: boolean) => void
  ) {
    if (!open && !window.confirm("当前机械表单尚未保存，确认放弃并关闭？"))
      return;
    setOpen(open);
  }
  const machinesInput = useMemo(
    () => ({ projectId: selectedProjectId }),
    [selectedProjectId]
  );
  const machines = trpc.machinery.listMachines.useQuery(machinesInput, {
    enabled: isAuthenticated && Boolean(selectedProjectId),
    retry: false,
  });
  /** 当前项目机械列表变更后优先保留选择，否则自动切换至首台设备。 */
  useEffect(() => {
    if (!machineId && machines.data?.length) setMachineId(machines.data[0].id);
    if (
      machineId &&
      machines.data &&
      !machines.data.some(item => item.id === machineId)
    )
      setMachineId(machines.data[0]?.id);
  }, [machineId, machines.data]);
  const selectedMachineId = machineId ?? 0;
  const detailInput = useMemo(
    () => ({ projectId: selectedProjectId, machineId: selectedMachineId }),
    [selectedProjectId, selectedMachineId]
  );
  const costsInput = useMemo(
    () => ({ ...detailInput, period }),
    [detailInput, period]
  );
  const previewInput = useMemo(
    () => ({
      ...detailInput,
      period,
      leaseUsageUnits: Number(leaseUsageUnits || 0),
      deductionAmount: 0,
    }),
    [detailInput, leaseUsageUnits, period]
  );
  const monthlyStatementsInput = useMemo(
    () => ({ projectId: selectedProjectId, period }),
    [period, selectedProjectId]
  );
  const monthlyStatementPreviewInput = useMemo(
    () => ({
      machineId: selectedMachineId,
      projectId: selectedProjectId,
      period,
      driverUserId: statementDraft.driverUserId
        ? Number(statementDraft.driverUserId)
        : null,
      machineWorkDays: Number(statementDraft.machineWorkDays || 0),
      machineOvertimeHours: Number(statementDraft.machineOvertimeHours || 0),
      driverMonthlyWage: Number(statementDraft.driverMonthlyWage || 0),
      driverWorkDays: Number(statementDraft.driverWorkDays || 0),
      driverOvertimeHours: Number(statementDraft.driverOvertimeHours || 0),
      signatureName: statementDraft.signatureName.trim() || null,
      remarks: statementDraft.remarks.trim() || null,
    }),
    [period, selectedMachineId, selectedProjectId, statementDraft]
  );
  const costOccurredAtIso = useMemo(() => {
    const occurredAt = new Date(costDraft.occurredAt);
    return Number.isNaN(occurredAt.getTime()) ? null : occurredAt.toISOString();
  }, [costDraft.occurredAt]);
  const leaseRules = trpc.machinery.listLeaseRules.useQuery(detailInput, {
    enabled:
      (activeTab === "settlements" || ruleDialogOpen) &&
      isAuthenticated &&
      Boolean(selectedProjectId) &&
      Boolean(selectedMachineId),
    retry: false,
  });
  const costs = trpc.machinery.listCosts.useQuery(costsInput, {
    enabled:
      (activeTab === "costs" ||
        Boolean(costHistoryMachineId) ||
        costDialogOpen) &&
      isAuthenticated &&
      Boolean(selectedProjectId) &&
      Boolean(selectedMachineId),
    retry: false,
  });
  const settlement = trpc.machinery.settlementPreview.useQuery(previewInput, {
    enabled:
      activeTab === "settlements" &&
      isAuthenticated &&
      Boolean(selectedProjectId) &&
      Boolean(selectedMachineId),
    retry: false,
  });
  const monthlyStatements = trpc.machinery.listMonthlyStatements.useQuery(
    monthlyStatementsInput,
    {
      enabled:
        activeTab === "settlements" &&
        isAuthenticated &&
        Boolean(selectedProjectId),
      retry: false,
    }
  );
  const machineAnalysis = trpc.machinery.getMachineAnalysis.useQuery(
    { ...detailInput, period },
    {
      enabled:
        (activeTab === "archives" || detailMachineId === selectedMachineId) &&
        isAuthenticated &&
        Boolean(selectedProjectId) &&
        Boolean(selectedMachineId),
      retry: false,
    }
  );
  const detailMaintenance = trpc.admin.assetMaintenance.list.useQuery(undefined, {
    enabled:
      isSuperAdmin &&
      detailMachineId === selectedMachineId &&
      detailTab === "maintenance" &&
      isAuthenticated,
    retry: false,
  });
  const leaseStatusPeriods = trpc.machinery.listLeaseStatusPeriods.useQuery(
    detailInput,
    {
      enabled: isAuthenticated && Boolean(selectedProjectId) && Boolean(selectedMachineId),
      retry: false,
    }
  );
  const paymentSettlements = trpc.machinery.listPaymentSettlements.useQuery(
    { projectId: selectedProjectId },
    {
      enabled:
        activeTab === "settlements" &&
        isAuthenticated &&
        Boolean(selectedProjectId),
      retry: false,
    }
  );
  const monthlyStatementPreview =
    trpc.machinery.previewMonthlyStatement.useQuery(
      monthlyStatementPreviewInput,
      {
        enabled:
          isAuthenticated &&
          statementDialogOpen &&
          Boolean(selectedProjectId) &&
          Boolean(selectedMachineId),
        retry: false,
      }
    );
  const fuelCostDefault = trpc.machinery.fuelCostDefault.useQuery(
    {
      projectId: selectedProjectId,
      occurredAt: costOccurredAtIso ?? new Date().toISOString(),
    },
    {
      enabled:
        isAuthenticated &&
        costDialogOpen &&
        costDraft.costType === "fuel" &&
        Boolean(selectedProjectId) &&
        Boolean(costOccurredAtIso),
      retry: false,
    }
  );
  const captureConfig = trpc.evidence.captureConfig.useQuery(undefined, {
    enabled: isAuthenticated,
    retry: false,
  });
  const evidenceUpload = trpc.evidence.upload.useMutation({
    onError: error =>
      toast.error(
        getUserFacingErrorMessage(error, "机械管理操作未完成，请稍后重试")
      ),
  });
  const reverseGeocode = trpc.location.reverseGeocode.useMutation();

  /** 油料单价始终从当前项目、当前加油发生时间有效的系统指导价回填；保存时服务端会再次复核。 */
  useEffect(() => {
    if (
      !costDialogOpen ||
      costDraft.costType !== "fuel" ||
      fuelCostDefault.data?.guidelinePrice === null ||
      fuelCostDefault.data?.guidelinePrice === undefined
    )
      return;
    const guidelinePrice = String(fuelCostDefault.data.guidelinePrice);
    setCostDraft(current =>
      current.unitPrice === guidelinePrice
        ? current
        : { ...current, unitPrice: guidelinePrice }
    );
  }, [
    costDialogOpen,
    costDraft.costType,
    fuelCostDefault.data?.guidelinePrice,
  ]);

  useEffect(() => {
    if (!costDialogOpen) return;
    const saved = readMobileDraft<typeof costLocalDraft>(costDraftKey);
    if (!saved || !hasMobileDraftContent(saved.value)) return;
    setCostDraft(current => ({ ...current, ...saved.value }));
    toast.info("已恢复这台设备上的机械费用文字草稿；照片需重新拍摄。");
    // 仅在费用窗口首次打开或切换机械时恢复。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [costDialogOpen, costDraftKey]);

  useEffect(() => {
    if (!dailyOperationDialogOpen) return;
    const saved = readMobileDraft<typeof dailyOperationLocalDraft>(
      dailyOperationDraftKey
    );
    if (!saved || !hasMobileDraftContent(saved.value)) return;
    setDailyOperationDraft(current => ({ ...current, ...saved.value }));
    toast.info("已恢复这台设备上的机械加班本机草稿，尚未提交审核。");
    // 仅在加班窗口首次打开或切换机械时恢复。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dailyOperationDialogOpen, dailyOperationDraftKey]);

  /** 相机流仅用于当前费用凭证直拍；关闭、取消或离开页面时立即关闭设备摄像头。 */
  function stopCostCamera() {
    costCameraStreamRef.current?.getTracks().forEach(track => track.stop());
    costCameraStreamRef.current = null;
    if (costCameraVideoRef.current) costCameraVideoRef.current.srcObject = null;
    setCostCameraOpen(false);
  }

  async function startCostCamera() {
    if (!navigator.mediaDevices?.getUserMedia)
      return toast.error(
        "当前浏览器不支持直接调用相机，请使用支持相机权限的手机浏览器"
      );
    try {
      stopCostCamera();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });
      costCameraStreamRef.current = stream;
      setCostCameraOpen(true);
    } catch {
      toast.error("无法打开后置相机。请在浏览器设置中允许相机权限后重试");
    }
  }

  function captureCostPhoto() {
    const video = costCameraVideoRef.current;
    if (!video?.videoWidth || !video.videoHeight)
      return toast.error("相机仍在启动，请稍候再拍照");
    const scale = Math.min(
      1,
      1920 / Math.max(video.videoWidth, video.videoHeight)
    );
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const context = canvas.getContext("2d");
    if (!context) return toast.error("当前浏览器不支持相机照片处理");
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      blob => {
        if (!blob) return toast.error("现场照片生成失败，请重新拍摄");
        if (costPhotoPreview) URL.revokeObjectURL(costPhotoPreview);
        const file = new File([blob], `machine-cost-${Date.now()}.jpg`, {
          type: "image/jpeg",
          lastModified: Date.now(),
        });
        setCostPhotoFile(file);
        setCostPhotoPreview(URL.createObjectURL(file));
        stopCostCamera();
      },
      "image/jpeg",
      0.92
    );
  }

  useEffect(() => {
    if (
      !costCameraOpen ||
      !costCameraVideoRef.current ||
      !costCameraStreamRef.current
    )
      return;
    costCameraVideoRef.current.srcObject = costCameraStreamRef.current;
    void costCameraVideoRef.current
      .play()
      .catch(() => toast.error("相机预览启动失败，请重新打开相机"));
  }, [costCameraOpen]);

  useEffect(
    () => () => {
      costCameraStreamRef.current?.getTracks().forEach(track => track.stop());
    },
    []
  );

  /** 写入成功后只失效相关服务端数据，避免在客户端手工计算或篡改成本金额。 */
  const saveMachine = trpc.machinery.saveMachine.useMutation({
    onSuccess: async () => {
      toast.success(editingMachineId ? "机械台账已更新" : "机械台账已建立");
      setMachineDialogOpen(false);
      setContactDialogOpen(false);
      await utils.machinery.listMachines.invalidate();
    },
    onError: error =>
      toast.error(
        getUserFacingErrorMessage(error, "机械管理操作未完成，请稍后重试")
      ),
  });
  const saveRule = trpc.machinery.saveLeaseRule.useMutation({
    onSuccess: async () => {
      toast.success("机械计价规则已保存");
      setRuleDialogOpen(false);
      await Promise.all([
        utils.machinery.listLeaseRules.invalidate(),
        utils.machinery.settlementPreview.invalidate(),
      ]);
    },
    onError: error =>
      toast.error(
        getUserFacingErrorMessage(error, "机械管理操作未完成，请稍后重试")
      ),
  });
  const saveCost = useGuardedMachineCost({
    identity: JSON.stringify([projectId, machineId, costDialogOpen, costDraft, costPhotoPreview]),
    onSuccess: async data => {
      clearMobileDraft(costDraftKey);
      resetCostForm();
      toast.success(
        data.dieselRefuelRecordId
          ? `机械柴油已归入柴油管理，金额 ${formatMoney(data.amount)}，无需重复登记`
          : `机械成本已录入，系统核算 ${formatMoney(data.amount)}${data.guidelinePriceId ? "，已采用系统柴油指导价" : ""}`
      );
      await Promise.all([
        utils.machinery.listCosts.invalidate(),
        utils.machinery.settlementPreview.invalidate(),
        utils.admin.diesel.invalidate(),
        utils.diesel.invalidate(),
      ]);
    },
    onError: error =>
      toast.error(
        getUserFacingErrorMessage(error, "机械管理操作未完成，请稍后重试")
      ),
  });
  const transitionCost = trpc.machinery.transitionCost.useMutation({
    onSuccess: async () => {
      toast.success("机械成本状态已更新");
      await Promise.all([
        utils.machinery.listCosts.invalidate(),
        utils.machinery.settlementPreview.invalidate(),
        utils.admin.diesel.invalidate(),
        utils.diesel.invalidate(),
      ]);
    },
    onError: error =>
      toast.error(
        getUserFacingErrorMessage(error, "机械管理操作未完成，请稍后重试")
      ),
  });
  const saveMonthlyStatement = trpc.machinery.saveMonthlyStatement.useMutation({
    onSuccess: async result => {
      toast.success(
        `会计明细已保存：总产值 ${formatMoney(result.preview.statement.totalOutput)}`
      );
      setStatementDialogOpen(false);
      await Promise.all([
        utils.machinery.listMonthlyStatements.invalidate(),
        utils.machinery.previewMonthlyStatement.invalidate(),
      ]);
    },
    onError: error =>
      toast.error(
        getUserFacingErrorMessage(error, "机械管理操作未完成，请稍后重试")
      ),
  });
  const transitionMonthlyStatement =
    trpc.machinery.transitionMonthlyStatement.useMutation({
      onSuccess: async () => {
        toast.success("会计明细状态已更新");
        await utils.machinery.listMonthlyStatements.invalidate();
      },
      onError: error =>
        toast.error(
          getUserFacingErrorMessage(error, "机械管理操作未完成，请稍后重试")
        ),
    });
  const saveDailyOperation = trpc.machinery.saveDailyOperation.useMutation({
    onSuccess: async () => {
      clearMobileDraft(dailyOperationDraftKey);
      resetDailyOperationForm();
      toast.success("加班记录已保存，等待审核");
      await Promise.all([
        utils.machinery.getMachineAnalysis.invalidate(),
        utils.machinery.listDailyOperations.invalidate(),
      ]);
    },
    onError: error =>
      toast.error(
        getUserFacingErrorMessage(error, "加班记录保存失败，请稍后重试")
      ),
  });

  /** 打开编辑对话框时仅加载当前台账的非敏感业务字段。 */
  function openMachineDialog(
    machine?: NonNullable<typeof machines.data>[number]
  ) {
    setEditingMachineId(machine?.id ?? null);
    setMachineDraft(
      machine
        ? {
            code: machine.code,
            name: machine.name,
            model: machine.model ?? "",
            ownership: machine.ownership,
            supplierName: machine.supplierName ?? "",
            plateOrAssetNo: machine.plateOrAssetNo ?? "",
            operatorPersonId: machine.operatorPersonId
              ? String(machine.operatorPersonId)
              : "",
            operatorUserId: machine.operatorUserId
              ? String(machine.operatorUserId)
              : "",
            driverName: machine.driverName ?? "",
            driverPhone: machine.driverPhone ?? "",
            status: machine.status,
            leaseBillingType: machine.leaseTerms?.billingType ?? "monthly",
            leaseRate: machine.leaseTerms?.rate
              ? String(machine.leaseTerms.rate)
              : "",
            leaseStartDate: machine.leaseTerms?.effectiveFrom
              ? new Date(machine.leaseTerms.effectiveFrom)
                  .toISOString()
                  .slice(0, 10)
              : "",
            leaseEndDate: machine.leaseTerms?.effectiveTo
              ? new Date(machine.leaseTerms.effectiveTo)
                  .toISOString()
                  .slice(0, 10)
              : "",
          }
        : EMPTY_MACHINE_DRAFT
    );
    setMachineDialogOpen(true);
  }

  function openMachineContactDialog(
    machine?: NonNullable<typeof machines.data>[number]
  ) {
    const targetMachine = machine ?? selectedMachine;
    if (!targetMachine) return toast.error("请先选择机械台账");
    setMachineId(targetMachine.id);
    openMachineDialog(targetMachine);
    setMachineDialogOpen(false);
    setContactDialogOpen(true);
  }

  /** 提交机械台账时前端只做必填体验校验，项目范围和跨项目编辑校验由服务端兜底。 */
  function submitMachine() {
    if (!assertMechanicalFormScope()) return;
    if (!selectedProjectId) return toast.error("请先选择项目");
    if (!machineDraft.code.trim() || !machineDraft.name.trim())
      return toast.error("请填写机械编号和名称");
    if (
      machineDraft.ownership === "leased" &&
      (!machineDraft.supplierName.trim() ||
        !machineDraft.leaseRate ||
        !machineDraft.leaseStartDate)
    )
      return toast.error("外租机械必须填写出租方、租金和起租日期");
    saveMachine.mutate({
      id: editingMachineId ?? undefined,
      projectId: selectedProjectId,
      code: machineDraft.code.trim(),
      name: machineDraft.name.trim(),
      model: machineDraft.model.trim() || null,
      ownership: machineDraft.ownership,
      supplierName: machineDraft.supplierName.trim() || null,
      plateOrAssetNo: machineDraft.plateOrAssetNo.trim() || null,
      operatorPersonId: machineDraft.operatorPersonId
        ? Number(machineDraft.operatorPersonId)
        : null,
      operatorUserId: machineDraft.operatorUserId
        ? Number(machineDraft.operatorUserId)
        : null,
      driverName: machineDraft.driverName.trim() || null,
      driverPhone: machineDraft.driverPhone.trim() || null,
      status: machineDraft.status,
      leaseTerms:
        machineDraft.ownership === "leased"
          ? {
              billingType: machineDraft.leaseBillingType,
              rate: Number(machineDraft.leaseRate),
              effectiveFrom: machineDraft.leaseStartDate,
              effectiveTo: machineDraft.leaseEndDate || null,
            }
          : null,
    });
  }

  /** 保存租赁规则时使用当前选定机械，避免客户端提交与机械无关的价格记录。 */
  function submitRule() {
    if (!assertMechanicalFormScope()) return;
    if (!selectedProjectId || !selectedMachineId)
      return toast.error("请先选择机械台账");
    if (!ruleDraft.rate) return toast.error("请填写合同计价单价");
    saveRule.mutate({
      machineId: selectedMachineId,
      projectId: selectedProjectId,
      billingType: ruleDraft.billingType,
      rate: Number(ruleDraft.rate),
      overtimeHourlyRate: Number(ruleDraft.overtimeHourlyRate || 0),
      effectiveFrom: ruleDraft.effectiveFrom,
      effectiveTo: ruleDraft.effectiveTo || null,
      status: ruleDraft.status,
    });
  }

  function openDailyOperationDialog(machineIdToUse = selectedMachineId) {
    if (!selectedProjectId || !machineIdToUse)
      return toast.error("请先选择项目和机械台账");
    const machine = machines.data?.find(item => item.id === machineIdToUse);
    setMachineId(machineIdToUse);
    setDailyOperationDraft({
      ...EMPTY_DAILY_OPERATION_DRAFT,
      occurredOn: getTodayText(),
      overtimeHourlyRate: "",
    });
    setDailyOperationDialogOpen(true);
  }

  function submitDailyOperation() {
    if (!assertMechanicalFormScope()) return;
    if (!selectedProjectId || !selectedMachineId)
      return toast.error("请先选择项目和机械台账");
    if (!dailyOperationDraft.occurredOn) return toast.error("请选择作业日期");
    if (
      !dailyOperationDraft.overtimeHours ||
      Number(dailyOperationDraft.overtimeHours) <= 0
    )
      return toast.error("请填写加班小时数");
    if (
      !dailyOperationDraft.overtimeHourlyRate ||
      Number(dailyOperationDraft.overtimeHourlyRate) < 0
    )
      return toast.error("请填写加班小时单价");
    saveDailyOperation.mutate({
      projectId: selectedProjectId,
      machineId: selectedMachineId,
      occurredOn: dailyOperationDraft.occurredOn,
      operatorUserId: selectedMachine?.operatorUserId ?? null,
      shiftCount: 0,
      shiftRate: 0,
      workHours: 0,
      overtimeHours: Number(dailyOperationDraft.overtimeHours || 0),
      overtimeHourlyRate: Number(dailyOperationDraft.overtimeHourlyRate || 0),
      outputAmount: 0,
      driverWageAmount: 0,
      remarks: dailyOperationDraft.remarks.trim() || null,
    });
  }

  /** 成本金额由服务端按数量和单价计算，移动端不传递可篡改的金额字段。 */
  async function openCostDialog(machineIdToUse = selectedMachineId) {
    if (!machineIdToUse) return toast.error("请先选择机械台账");
    stopCostCamera();
    setMachineId(machineIdToUse);
    if (costPhotoPreview) URL.revokeObjectURL(costPhotoPreview);
    setCostPhotoFile(null);
    setCostPhotoPreview(null);
    const occurredAt = new Date();
    setCostDraft({
      costType: "fuel",
      costName: "",
      quantity: "",
      unitPrice: "",
      occurredAt: toDeviceDateTimeInput(occurredAt),
      remarks: "",
    });
    setCostDialogOpen(true);
    if (!selectedProjectId) return;
    try {
      const defaultPrice = await utils.machinery.fuelCostDefault.fetch({
        projectId: selectedProjectId,
        occurredAt: occurredAt.toISOString(),
      });
      if (defaultPrice.guidelinePrice !== null) {
        setCostDraft(current =>
          current.costType === "fuel"
            ? { ...current, unitPrice: String(defaultPrice.guidelinePrice) }
            : current
        );
        toast.info(
          `已带入 ${defaultPrice.occurredOn} 有效柴油指导价 ¥${formatAmount(defaultPrice.guidelinePrice)}/L`
        );
      } else {
        toast.warning(
          "当前加油时间未匹配到有效柴油指导价，请先在柴油管理维护指导价"
        );
      }
    } catch (error) {
      toast.error(
        getUserFacingErrorMessage(error, "柴油指导价读取失败，请稍后重试")
      );
    }
  }

  async function submitCost() {
    if (!assertMechanicalFormScope()) return;
    if (!selectedProjectId || !selectedMachineId)
      return toast.error("请先选择机械台账");
    if (!costDraft.costName.trim()) return toast.error("请填写费用名称");
    if (
      !costDraft.quantity ||
      (!costDraft.unitPrice && costDraft.costType !== "fuel")
    )
      return toast.error("请填写数量与单价");
    if (costDraft.costType === "fuel" && !fuelCostDefault.data?.guidelinePrice)
      return toast.error(
        fuelCostDefault.error?.message ||
          "当前加油时间未匹配到有效柴油指导价，请先在柴油管理维护指导价"
      );
    await saveCost.prepare(async ({ assertCurrent }) => {
      let evidenceId: number | null = null;
      if (costPhotoFile) {
        const location = await getCurrentLocation();
        assertCurrent();
        if (captureConfig.data?.location.required && !location)
          throw new Error("当前项目要求费用照片上传时读取现场定位");
        const locationAddress = location
          ? (
              await reverseGeocode.mutateAsync({
                latitude: location.latitude,
                longitude: location.longitude,
              })
            ).address
          : null;
        assertCurrent();
        const capturedAt = new Date();
        const template =
          captureConfig.data?.watermark ?? DEFAULT_EVIDENCE_WATERMARK_TEMPLATE;
        const projectName =
          projectOptions.data?.find(item => item.id === selectedProjectId)
            ?.name ?? `项目 #${selectedProjectId}`;
        const machine = machines.data?.find(
          item => item.id === selectedMachineId
        );
        const antiCounterfeit = `${selectedProjectId}-${selectedMachineId}-${capturedAt.getTime().toString(36).toUpperCase()}`;
        const categoryLabel = {
          fuel: "油料",
          repair: "维修",
          overtime: "加班",
          mobilization: "进退场",
          other: "其他",
        }[costDraft.costType];
        const values: Record<string, string> = {
          capturedAt: `拍摄时间：${formatChinaDateTime(capturedAt)}`,
          principal: `费用录入人：${user?.name || "当前管理员"}`,
          weather: `费用类别：${categoryLabel}`,
          location: `详细地点：${locationAddress || "未取得"}`,
          coordinates: `详细地点：${locationAddress || "未取得"}`,
          organization: `施工单位：${template.organizationLabel}`,
          project: `项目名称：${projectName}`,
          antiCounterfeit: `防伪编号：${antiCounterfeit}`,
        };
        const lines = template.fields
          .map(field => values[field])
          .filter(Boolean);
        const watermarkedFile = await createWatermarkedCostImage(
          costPhotoFile,
          lines,
          template
        );
        assertCurrent();
        const base64Data = await readImageAsBase64(watermarkedFile);
        assertCurrent();
        const upload = await evidenceUpload.mutateAsync({
          projectId: selectedProjectId,
          sourceType: "other",
          sourceId: `machine-cost-pending-${selectedMachineId}-${capturedAt.getTime()}`,
          description:
            `机械费用 · ${machine?.name ?? selectedMachineId} · ${costDraft.costName.trim()} · ${categoryLabel}${costDraft.remarks.trim() ? ` · ${costDraft.remarks.trim()}` : ""}`.slice(
              0,
              500
            ),
          capturedAt: capturedAt.toISOString(),
          longitude: location?.longitude ?? null,
          latitude: location?.latitude ?? null,
          fileName: watermarkedFile.name,
          mimeType: "image/jpeg",
          base64Data,
        });
        assertCurrent();
        evidenceId = upload.id;
        if (!evidenceId) throw new Error("费用水印照片归档失败");
      }
      return {
        machineId: selectedMachineId,
        projectId: selectedProjectId,
        costType: costDraft.costType,
        costName: costDraft.costName.trim(),
        quantity: Number(costDraft.quantity),
        unitPrice: Number(costDraft.unitPrice),
        occurredAt: new Date(costDraft.occurredAt).toISOString(),
        evidenceId,
        remarks: costDraft.remarks.trim() || null,
      };
    });
  }

  /** 月结预览仅使用当前受服务端项目范围约束的结算快照，不在前端重算金额。 */
  function printMonthlySettlement() {
    if (!selectedMachine || !settlement.data)
      return toast.error("请先选择机械并等待月结预览完成");
    const projectName =
      projectOptions.data?.find(item => item.id === selectedProjectId)?.name ??
      "—";
    const costs = settlement.data.costBreakdown;
    try {
      openA4LandscapePrintDocument({
        title: "机械月度结算预览表",
        bodyHtml: `<h1>机械月度结算预览表</h1><p class="sub">项目：${escapePrintHtml(projectName)}　设备：${escapePrintHtml(selectedMachine.name)}（${escapePrintHtml(selectedMachine.code)}）　期间：${escapePrintHtml(period)}</p><hr class="rule" /><table><thead><tr><th>本期结算预览</th><th>纳入成本记录</th><th>油料成本</th><th>维修成本</th><th>加班成本</th><th>进退场成本</th></tr></thead><tbody><tr><td class="right">${escapePrintHtml(formatMoney(settlement.data.settlement.totalAmount))}</td><td class="right">${escapePrintHtml(settlement.data.costRecordCount)} 笔</td><td class="right">${escapePrintHtml(formatMoney(costs.fuelAmount))}</td><td class="right">${escapePrintHtml(formatMoney(costs.repairAmount))}</td><td class="right">${escapePrintHtml(formatMoney(costs.overtimeAmount))}</td><td class="right">${escapePrintHtml(formatMoney(costs.mobilizationAmount))}</td></tr></tbody></table><p class="sub">本页仅供项目月结核对，数据来自当前已授权成本台账。生成时间：${escapePrintHtml(formatChinaDateTime(new Date()))}</p>`,
      });
    } catch (error) {
      toast.error(
        getUserFacingErrorMessage(error, "无法生成月结打印文档，请稍后重试")
      );
    }
  }

  if (loading || !isAuthenticated || projectOptions.isLoading)
    return (
      <MobileAccessGate
        isAuthenticated={isAuthenticated}
        isLoading={loading || (isAuthenticated && projectOptions.isLoading)}
        authLoadingTimedOut={authLoadingTimedOut}
        loadingText="正在加载机械管理权限…"
        title="机械管理"
        description="请使用企业统一身份进入已授权项目的机械台账。"
        Icon={Cog}
        onRetry={() => {
          void refresh();
          void projectOptions.refetch();
        }}
      />
    );

  const selectedMachine = machines.data?.find(
    machine => machine.id === selectedMachineId
  );
  const totalCost =
    costs.data
      ?.filter(item => item.status !== "void")
      .reduce((sum, item) => sum + Number(item.amount), 0) ?? 0;
  const workingCount =
    machines.data?.filter(item => item.status === "working").length ?? 0;

  return (
    <div className="min-h-screen bg-[#f8f1e7] text-[#3b2118]">
      <div className="mobile-viewport-shell mx-auto min-h-screen max-w-xl bg-[#fdf7ee] pb-24 shadow-[0_0_50px_rgba(74,42,29,.12)]">
        <header className="relative overflow-hidden bg-[#3a2117] px-5 pb-6 pt-5 text-[#fff7ea] print:hidden">
          <div className="pointer-events-none absolute inset-0 opacity-[0.12] [background-image:linear-gradient(rgba(255,238,215,.32)_1px,transparent_1px),linear-gradient(90deg,rgba(255,238,215,.32)_1px,transparent_1px)] [background-size:24px_24px]" />
          <div className="relative flex items-center justify-between">
            <button
              aria-label="返回移动工作台"
              className="grid h-10 w-10 place-items-center rounded-full bg-white/10 active:scale-95"
              onClick={() => navigate("/mobile")}
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div className="text-center">
              <p className="text-sm font-semibold">机械管理</p>
              <p className="mt-0.5 text-[0.6875rem] text-[#e8cfb2]">
                台账 · 成本 · 月度结算
              </p>
            </div>
            <button
              aria-label="查看机械计价说明"
              className="grid h-10 w-10 place-items-center rounded-full bg-white/10 active:scale-95"
              onClick={() =>
                toast.info("成本录入后须经审核与财务结算，已结算记录不可回退。")
              }
            >
              <CircleHelp className="h-5 w-5" />
            </button>
          </div>
          <div className="relative mt-5 flex items-end justify-between">
            <div>
              <p className="text-xs text-[#e8cfb2]">当前项目</p>
              <p className="mt-1 text-lg font-semibold">
                {projectOptions.data?.find(
                  item => item.id === selectedProjectId
                )?.name ?? "请选择项目"}
              </p>
            </div>
            <Wrench className="h-6 w-6 text-[#e7b779]" />
          </div>
        </header>
        <main className="space-y-5 px-5 py-5">
          {projectOptions.isError ? (
            <Card className="border-[#f0d8c4] bg-[#fff7ef]">
              <CardContent className="p-4 text-sm text-[#9c4d27]">
                <p>模块权限加载失败，请检查网络或重新登录后重试。</p>
                <Button
                  className="mt-3"
                  size="sm"
                  variant="outline"
                  onClick={() => void projectOptions.refetch()}
                >
                  重新获取授权项目
                </Button>
              </CardContent>
            </Card>
          ) : !projectOptions.data?.length ? (
            <Card className="border-0 bg-white shadow-[0_8px_22px_rgba(71,42,30,.07)]">
              <CardContent className="p-8 text-center">
                <HardHat className="mx-auto h-8 w-8 text-[#ad6335]" />
                <h2 className="mt-3 font-semibold">暂无授权项目</h2>
                <p className="mt-2 text-xs leading-5 text-[#765544]">
                  请联系超级管理员为机械管理岗位分配项目或组织数据范围。
                </p>
              </CardContent>
            </Card>
          ) : (
            <>
              <section className="grid grid-cols-1 gap-2 print:hidden">
                <div className="min-w-0">
                  <Label className="mb-1 block px-1 text-[0.6875rem] font-medium text-[#765544]" htmlFor="machinery-project-select">选择项目</Label>
                  <Select
                    value={projectId ? String(projectId) : undefined}
                    onValueChange={value => {
                      if (
                        machineDialogOpen ||
                        contactDialogOpen ||
                        ruleDialogOpen ||
                        costDialogOpen ||
                        statementDialogOpen ||
                        dailyOperationDialogOpen
                      ) {
                        toast.warning("请先保存或关闭机械表单再切换项目");
                        return;
                      }
                      setProjectId(Number(value));
                      setMachineId(undefined);
                      setCostHistoryMachineId(null);
                    }}
                  >
                    <SelectTrigger id="machinery-project-select" className="h-11 w-full min-w-0 border-[#e9d8c6] bg-white text-[#4d2e22]">
                      <SelectValue placeholder="选择已授权项目" />
                    </SelectTrigger>
                    <SelectContent>
                      {projectOptions.data?.map(project => (
                        <SelectItem key={project.id} value={String(project.id)}>
                          {project.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="min-w-0">
                  <Label className="mb-1 block px-1 text-[0.6875rem] font-medium text-[#765544]" htmlFor="machinery-period">机械结算期间</Label>
                  <Input
                    id="machinery-period"
                    aria-label="机械结算期间"
                    className="h-11 w-full min-w-0 border-[#e9d8c6] bg-white"
                    type="month"
                    value={period}
                    onChange={event => {
                      if (statementDialogOpen || ruleDialogOpen) return;
                      setPeriod(event.target.value);
                    }}
                  />
                </div>
              </section>
              <Select
                value={machineId ? String(machineId) : undefined}
                onValueChange={value => {
                  if (
                    machineDialogOpen ||
                    contactDialogOpen ||
                    costDialogOpen ||
                    statementDialogOpen ||
                    dailyOperationDialogOpen ||
                    ruleDialogOpen
                  ) {
                    toast.warning("请先保存或关闭当前表单再切换机械");
                    return;
                  }
                  setMachineId(Number(value));
                }}
              >
                <SelectTrigger className="h-11 w-full min-w-0 max-w-full bg-white">
                  <SelectValue placeholder="选择机械" />
                </SelectTrigger>
                <SelectContent>
                  {machines.data?.map(machine => (
                    <SelectItem key={machine.id} value={String(machine.id)}>
                      {machine.name} · {machine.code}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Card className="border-0 bg-white shadow-[0_6px_18px_rgba(71,42,30,.06)]">
                  <CardContent className="p-3.5">
                    <p className="text-lg font-semibold">
                      {machines.data?.length ?? 0}
                    </p>
                    <p className="mt-1 text-[0.6875rem] text-[#8f7566]">机械总数</p>
                  </CardContent>
                </Card>
                <Card className="border-0 bg-white shadow-[0_6px_18px_rgba(71,42,30,.06)]">
                  <CardContent className="p-3.5">
                    <p className="text-lg font-semibold text-[#47754d]">
                      {workingCount}
                    </p>
                    <p className="mt-1 text-[0.6875rem] text-[#8f7566]">作业中</p>
                  </CardContent>
                </Card>
                <Card className="border-0 bg-white shadow-[0_6px_18px_rgba(71,42,30,.06)]">
                  <CardContent className="p-3.5">
                    <p className="text-sm font-semibold">
                      {costs.isLoading
                        ? "读取中…"
                        : costs.data
                          ? formatMoney(totalCost)
                          : "费用栏目查看"}
                    </p>
                    <p className="mt-1 text-[0.6875rem] text-[#8f7566]">
                      本机当月成本（有效台账）
                    </p>
                  </CardContent>
                </Card>
                <Card className="border-0 bg-[#e7f1e5] shadow-[0_6px_18px_rgba(71,42,30,.06)]">
                  <CardContent className="p-3.5">
                    <p className="text-sm font-semibold text-[#47754d]">
                      {settlement.isLoading
                        ? "读取中…"
                        : settlement.data
                          ? formatMoney(settlement.data.settlement.totalAmount)
                          : "租金栏目查看"}
                    </p>
                    <p className="mt-1 text-[0.6875rem] text-[#638365]">
                      本机租金应付预览
                    </p>
                  </CardContent>
                </Card>
                <Card className="border-0 bg-[#fff4df] shadow-[0_6px_18px_rgba(71,42,30,.06)] col-span-2">
                  <CardContent className="p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#7a4728]">租金状态</p>
                        <p className="mt-1 text-xs text-[#8f684c]">
                          {leaseStatusPeriods.data?.some(row => row.status === "stopped")
                            ? "已停止计租"
                            : settlement.data?.leaseStatus?.pausedDays
                              ? `暂停 ${settlement.data.leaseStatus.pausedDays} 天 · 有效计租 ${settlement.data.leaseStatus.billableDays} 天`
                              : leaseStatusPeriods.data?.some(row => row.status === "paused")
                                ? `已登记 ${leaseStatusPeriods.data.filter(row => row.status === "paused").length} 段暂停`
                                : "正常计租"}
                        </p>
                      </div>
                      <span className="rounded-full bg-white/70 px-2 py-0.5 text-[0.625rem] text-[#7a4728]">
                        在设备台账对应设备操作
                      </span>
                    </div>
                    {leaseStatusPeriods.data?.length ? (
                      <div className="mt-2 space-y-1 text-xs text-[#7a4728]">
                        {leaseStatusPeriods.data.map(row => (
                          <p key={row.id}>{row.status === "paused" ? "暂停" : "停止"}：{row.startsOn} 至 {row.endsOn || (row.status === "paused" ? "暂停中（未补录恢复日期）" : "永久")} · {row.reason}</p>
                        ))}
                      </div>
                    ) : null}
                  </CardContent>
                </Card>
              </section>
              <section className="rounded-2xl bg-[#f0dfc7] px-4 py-3 print:hidden">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold">{period} 机械月结</p>
                    <p className="mt-1 text-xs text-[#7d563d]">
                      合同规则、成本台账与结算状态均以服务端记录为准。
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="gap-1 text-[#8b3f20] hover:bg-[#e8cda9]"
                    disabled={
                      activeTab !== "settlements" ||
                      !selectedMachineId ||
                      !settlement.data
                    }
                    onClick={printMonthlySettlement}
                  >
                    <Printer className="h-4 w-4" />
                    打印月结
                  </Button>
                </div>
              </section>
              <section className="print:hidden">
                <Button
                  variant="outline"
                  className="w-full border-[#d9b997] bg-white text-[#7a4728]"
                  disabled={!selectedProjectId}
                  onClick={() => setMachineryPrintOpen(true)}
                >
                  <Printer className="mr-1.5 h-4 w-4" />
                  机械成本汇总 PDF
                </Button>
              </section>
              <section className="hidden print:block">
                <h1 className="text-center text-xl font-semibold">
                  机械月度结算预览表
                </h1>
                <p className="mt-2 text-center text-sm">
                  项目：
                  {projectOptions.data?.find(
                    item => item.id === selectedProjectId
                  )?.name ?? "—"}
                  　设备：{selectedMachine?.name ?? "—"}　期间：{period}
                </p>
                <div className="mt-4 grid grid-cols-3 gap-3 text-center">
                  <div>
                    合同计价
                    <p className="mt-1 font-semibold">
                      {settlement.isLoading
                        ? "读取中…"
                        : settlement.data
                          ? formatMoney(settlement.data.settlement.totalAmount)
                          : "租金栏目查看"}
                    </p>
                  </div>
                  <div>
                    成本记录
                    <p className="mt-1 font-semibold">
                      {settlement.data?.costRecordCount ?? 0} 笔
                    </p>
                  </div>
                  <div>
                    生成时间
                    <p className="mt-1 font-semibold">
                      {formatChinaDateTime(new Date())}
                    </p>
                  </div>
                </div>
              </section>
              <BusinessWorkspaceNavigation
                tabs={MACHINERY_WORKSPACE_TABS}
                value={
                  activeTab as (typeof MACHINERY_WORKSPACE_TABS)[number]["value"]
                }
                onValueChange={setActiveTab}
                label="机械工作区栏目"
                disabled={
                  machineDialogOpen ||
                  contactDialogOpen ||
                  ruleDialogOpen ||
                  costDialogOpen ||
                  statementDialogOpen ||
                  dailyOperationDialogOpen
                }
              />
              <Tabs value={activeTab} onValueChange={setActiveTab}>
                <TabsContent value="archives" className="mt-4 space-y-3">
                  <div className="flex flex-col gap-2 min-[430px]:flex-row min-[430px]:items-center min-[430px]:justify-between">
                    <div className="min-w-0">
                      <h2 className="text-base font-semibold">设备台账</h2>
                      <p className="mt-0.5 text-xs text-[#8f7566]">
                        自有与外租机械统一管理
                      </p>
                    </div>
                    {canManageMachinery ? (
                      <div className="grid w-full grid-cols-2 gap-2 min-[430px]:flex min-[430px]:w-auto min-[430px]:shrink-0">
                        <Button
                          size="sm"
                          variant="outline"
                          className="w-full border-[#d7b392] text-[#8a4b25] min-[430px]:w-auto"
                          disabled={!selectedMachineId}
                          onClick={() => openDailyOperationDialog()}
                        >
                          <HardHat className="mr-1 h-4 w-4" />
                          登记加班
                        </Button>
                        <Button
                          size="sm"
                          className="w-full bg-[#a85f30] text-white hover:bg-[#8e4b22] min-[430px]:w-auto"
                          onClick={() => openMachineDialog()}
                        >
                          <Plus className="mr-1 h-4 w-4" />
                          录入机械
                        </Button>
                      </div>
                    ) : null}
                  </div>
                  {machines.isLoading ? (
                    <Card className="border-0 bg-white">
                      <CardContent className="p-5 text-center text-sm text-[#8f7566]">
                        正在加载机械台账…
                      </CardContent>
                    </Card>
                  ) : null}
                  {!machines.isLoading && !machines.data?.length ? (
                    <Card className="border-0 bg-white">
                      <CardContent className="p-6 text-center text-sm text-[#8f7566]">
                        当前项目尚未录入机械台账。
                      </CardContent>
                    </Card>
                  ) : null}
                  {machines.data?.map(machine => {
                    const status = getMachineStatus(machine.status);
                    return (
                      <Card
                        key={machine.id}
                        className={`border-0 bg-white shadow-[0_6px_18px_rgba(71,42,30,.06)] ${machine.id === selectedMachineId ? "ring-2 ring-[#d6a273]/60" : ""}`}
                      >
                        <CardContent className="p-2.5">
                          <div className="flex items-start justify-between gap-3">
                            <button
                              className="min-w-0 text-left"
                              onClick={() => {
                                setMachineId(machine.id);
                                setDetailTab("basic");
                                setDetailMachineId(machine.id);
                              }}
                            >
                              <div className="flex flex-wrap items-center gap-2">
                                <h3 className="font-semibold">
                                  {machine.name}
                                </h3>
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[0.625rem] ${status.className}`}
                                >
                                  {status.label}
                                </span>
                                {machine.leaseStopped ? (
                                  <span className="rounded-full bg-[#f6e5e1] px-2 py-0.5 text-[0.625rem] text-[#9c3d2e]">
                                    已停止计租
                                  </span>
                                ) : machine.leasePaused ? (
                                  <span className="rounded-full bg-[#fff0d9] px-2 py-0.5 text-[0.625rem] text-[#9a5a1e]">
                                    暂停作业中
                                  </span>
                                ) : null}
                              </div>
                              <p className="mt-1 text-xs text-[#8f7566]">
                                {machine.code} ·{" "}
                                {machine.ownership === "owned"
                                  ? "公司自有"
                                  : "外租机械"}{" "}
                                · {machine.model || "未填型号"}
                              </p>
                            </button>
                            {isSuperAdmin ? (
                              <button
                                aria-label={`编辑${machine.name}台账`}
                                className="grid h-8 w-8 place-items-center rounded-lg bg-[#f7ead8] text-[#975227] active:scale-95"
                                onClick={() => openMachineDialog(machine)}
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                            ) : null}
                          </div>
                          <div className="mt-1.5 grid grid-cols-2 gap-x-2 gap-y-0.5 rounded-lg bg-[#fcf8f2] px-2.5 py-1.5 text-[0.625rem] leading-4 text-[#765a49]">
                            <span>
                              资产/车牌：{machine.plateOrAssetNo || "未录入"}
                            </span>
                            <span>
                              操作员（责任人）：
                              {machine.operatorName || "未绑定"}
                            </span>
                            <span>
                              驾驶员：{machine.driverName || "未录入"}
                            </span>
                            <span>
                              驾驶员手机：{machine.driverPhone || "未录入"}
                            </span>
                            <span className="col-span-2">
                              供应方：{machine.supplierName || "—"}
                            </span>
                          </div>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 border-[#d7b392] px-2 text-[0.6875rem] text-[#8a4b25]"
                              onClick={() => {
                                setMachineId(machine.id);
                                setCostHistoryMachineId(current =>
                                  current === machine.id ? null : machine.id
                                );
                              }}
                            >
                              <ReceiptText className="mr-1 h-3.5 w-3.5" />
                              成本记录
                            </Button>
                            <Button
                              size="sm"
                              className="h-7 bg-[#a85f30] px-2 text-[0.6875rem] text-white hover:bg-[#8e4b22]"
                              onClick={() => openCostDialog(machine.id)}
                            >
                              <Plus className="mr-1 h-3.5 w-3.5" />
                              费用录入
                            </Button>
                            {canManageMachinery ? (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 border-[#d7b392] px-2 text-[0.6875rem] text-[#8a4b25]"
                                onClick={() =>
                                  openDailyOperationDialog(machine.id)
                                }
                              >
                                <HardHat className="mr-1 h-3.5 w-3.5" />
                                登记加班
                              </Button>
                            ) : null}
                            {canManageMachinery ? (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 border-[#d7b392] px-2 text-[0.6875rem] text-[#8a4b25]"
                                onClick={() =>
                                  setLeaseMachine({
                                    id: machine.id,
                                    name: machine.name,
                                  })
                                }
                              >
                                <CalendarRange className="mr-1 h-3.5 w-3.5" />
                                {machine.leaseStopped ? "租金记录" : "暂停作业"}
                              </Button>
                            ) : null}
                            {isSuperAdmin ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 px-2 text-[0.6875rem] text-[#8a4b25]"
                                onClick={() =>
                                  openMachineContactDialog(machine)
                                }
                              >
                                维护联系人
                              </Button>
                            ) : null}
                          </div>
                          {costHistoryMachineId === machine.id &&
                          selectedMachineId === machine.id ? (
                            <div className="mt-2 rounded-lg border border-[#ead9c8] bg-[#fffdf9] p-2">
                              <div className="flex items-center justify-between">
                                <p className="text-[0.6875rem] font-semibold text-[#6d3f2b]">
                                  {period} 成本记录
                                </p>
                                <button
                                  className="text-[0.625rem] text-[#8f7566]"
                                  onClick={() => setCostHistoryMachineId(null)}
                                >
                                  收起
                                </button>
                              </div>
                              {costs.isLoading ? (
                                <p className="py-2 text-[0.6875rem] text-[#8f7566]">
                                  正在读取成本…
                                </p>
                              ) : !costs.data?.length ? (
                                <p className="py-2 text-[0.6875rem] text-[#8f7566]">
                                  本期暂无成本记录。
                                </p>
                              ) : (
                                <div className="mt-1 divide-y divide-[#f0e4d7]">
                                  {costs.data.map(cost => {
                                    const costStatus = getCostStatus(
                                      cost.status
                                    );
                                    return (
                                      <div
                                        key={cost.id}
                                        className="py-2 text-[0.625rem] text-[#765a49]"
                                      >
                                        <div className="flex items-center justify-between gap-2">
                                          <span>
                                            {cost.costName || "未命名费用"} ·{" "}
                                            {cost.costType === "fuel"
                                              ? "油料"
                                              : cost.costType === "repair"
                                                ? "维修"
                                                : cost.costType === "overtime"
                                                  ? "加班"
                                                  : cost.costType ===
                                                      "mobilization"
                                                    ? "进退场"
                                                    : "其他"}{" "}
                                            · {formatChinaDate(cost.occurredAt)}
                                          </span>
                                          <span className="font-semibold text-[#6d3f2b]">
                                            {formatMoney(cost.amount)}
                                          </span>
                                        </div>
                                        <StoredDocumentNumber record={cost} />
                                        <div className="mt-0.5 flex items-center justify-between">
                                          <span>
                                            {cost.remarks ||
                                              `${formatQuantityValue(cost.quantity)} × ${formatMoney(cost.unitPrice)}`}
                                          </span>
                                          <span
                                            className={costStatus.className}
                                          >
                                            {costStatus.label}
                                          </span>
                                        </div>
                                        {cost.evidenceId ? (
                                          <span className="mt-0.5 block text-[#47754d]">
                                            已关联水印照片
                                          </span>
                                        ) : null}
                                        {cost.status === "draft" && cost.canEdit ? (
                                          <Button size="sm" variant="outline" className="mt-1" onClick={() => setCostEditTarget({ id: cost.id, projectId: selectedProjectId, machineId: cost.machineId })}>修改草稿</Button>
                                        ) : null}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          ) : null}
                        </CardContent>
                      </Card>
                    );
                  })}
                  <Dialog
                    open={detailMachineId === selectedMachineId && Boolean(selectedMachine)}
                    onOpenChange={open => {
                      if (!open) setDetailMachineId(null);
                    }}
                  >
                    <DialogContent className="max-h-[92dvh] w-[calc(100vw-1rem)] overflow-y-auto p-4">
                      <DialogHeader>
                        <DialogTitle>{selectedMachine?.name || "机械"} · 机械业务详情</DialogTitle>
                      </DialogHeader>
                      <BusinessWorkspaceNavigation
                        tabs={MACHINERY_DETAIL_TABS}
                        value={detailTab}
                        onValueChange={setDetailTab}
                        label="机械详情分区"
                      />
                      {detailTab === "basic" ? (
                        <div className="space-y-3 text-sm">
                          <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#fcf8f2] p-3 text-xs text-[#6d4b3a]">
                            <p>编号：{selectedMachine?.code}</p>
                            <p>型号：{selectedMachine?.model || "未登记"}</p>
                            <p>资产/车牌：{selectedMachine?.plateOrAssetNo || "未登记"}</p>
                            <p>油箱：{selectedMachine?.fuelTankCapacityLiters ? `${formatQuantityValue(selectedMachine.fuelTankCapacityLiters)} L` : "未登记"}</p>
                            <p>驾驶员：{selectedMachine?.driverName || "未登记"}</p>
                            <p>手机：{selectedMachine?.driverPhone || "未登记"}</p>
                            <p>操作员：{selectedMachine?.operatorName || "未绑定"}</p>
                            <p>老板：{selectedMachine?.ownerName || "未绑定"}</p>
                            <p className="col-span-2">产权：{selectedMachine?.ownership === "leased" ? "外租" : "自有"} · {selectedMachine?.supplierName || "—"}</p>
                            <p className="col-span-2">合同：{selectedMachine?.leaseTerms ? `${selectedMachine.leaseTerms.billingType === "monthly" ? "月租" : selectedMachine.leaseTerms.billingType === "daily" ? "日租" : selectedMachine.leaseTerms.billingType === "hourly" ? "小时租" : "台班"} ${formatMoney(selectedMachine.leaseTerms.rate)}` : "未配置计价规则"}</p>
                          </div>
                          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
                            <p className="font-semibold">租金状态</p>
                            <p className="mt-1">
                              {selectedMachine?.leaseStopped
                                ? "已停止计租"
                                : machineAnalysis.data?.leaseStatus?.pausedDays
                                  ? `暂停 ${machineAnalysis.data.leaseStatus.pausedDays} 天不计租，恢复当日起重新计租`
                                  : selectedMachine?.leasePaused
                                    ? "暂停作业中，不计租金"
                                    : "正常计租"}
                            </p>
                            {leaseStatusPeriods.data?.map(row => (
                              <p key={row.id} className="mt-1">
                                {row.status === "paused" ? "暂停作业" : "停止租金"}：{row.startsOn} 至 {row.endsOn || (row.status === "paused" ? "暂停中" : "永久")} · {row.reason}
                              </p>
                            ))}
                          </div>
                          <div className="rounded-xl border bg-white p-3">
                            <div className="flex items-end justify-between gap-2">
                              <div>
                                <p className="font-semibold">租金详细账单</p>
                                <p className="text-xs text-[#8f7566]">起租 {machineAnalysis.data?.leaseBilling?.startOn || "未配置"} · 截止 {machineAnalysis.data?.leaseBilling?.asOfOn || "—"}</p>
                              </div>
                              <p className="font-semibold text-[#47754d]">{formatMoney(machineAnalysis.data?.leaseBilling?.totalAmount)}</p>
                            </div>
                            {machineAnalysis.data?.leaseBilling?.startOn ? (
                              <>
                                <div className="mt-2 grid grid-cols-2 gap-1 text-xs text-[#6d4b3a]">
                                  <span>自然日 {machineAnalysis.data.leaseBilling.totalDays} 天</span>
                                  <span>有效计租 {machineAnalysis.data.leaseBilling.billableDays} 天</span>
                                  <span>暂停 {machineAnalysis.data.leaseBilling.pausedDays} 天</span>
                                  <span>停止 {machineAnalysis.data.leaseBilling.stoppedDays} 天</span>
                                </div>
                                <div className="mt-2 max-h-64 space-y-1 overflow-y-auto">
                                  {machineAnalysis.data.leaseBilling.days.slice().reverse().map(day => (
                                    <div key={day.date} className="flex items-center justify-between gap-2 rounded-lg bg-[#fcf8f2] px-2 py-1.5 text-xs">
                                      <span>{day.date} · {day.status === "billable" ? "正常计租" : day.status === "paused" ? "暂停" : day.status === "stopped" ? "已停止" : "无计价规则"}</span>
                                      <span className="font-medium">{formatMoney(day.amount)}</span>
                                    </div>
                                  ))}
                                </div>
                              </>
                            ) : (
                              <p className="mt-2 text-xs text-[#8f7566]">尚未配置有效租金合同，暂时无法生成累计账单。</p>
                            )}
                          </div>
                          {machineAnalysis.data ? (
                            <div className="rounded-xl border bg-white p-3">
                              <MachineFinanceCharts
                                daily={machineAnalysis.data.daily}
                                monthly={machineAnalysis.data.monthly}
                                period={period}
                              />
                            </div>
                          ) : null}
                          <div className="rounded-xl border bg-white p-3">
                            <p className="font-semibold">加油与日费用</p>
                            <p className="mt-1 text-xs text-[#8f7566]">{period} 日凭证，油料来自柴油领用台账。</p>
                            {machineAnalysis.isLoading ? <p className="mt-2 text-xs">正在读取日费用…</p> : null}
                            <div className="mt-2 space-y-2">
                              {(machineAnalysis.data?.daily ?? []).map(row => (
                                <div key={row.date} className="rounded-lg bg-[#fcf8f2] p-2 text-xs text-[#6d4b3a]">
                                  <div className="flex justify-between gap-2 font-medium">
                                    <span>{row.date}</span>
                                    <span>{formatMoney(row.netIncome)}</span>
                                  </div>
                                  <p className="mt-1">加油 {formatQuantityValue(row.fuelLiters)} L · {formatMoney(row.fuelAmount)}</p>
                                  <p>加班 {formatQuantityValue(row.overtimeHours)} 小时 · {formatMoney(row.overtimeAmount)}</p>
                                  <p>维修 {formatMoney(row.repairAmount)} · 保养 {formatMoney(row.maintenanceAmount)} · 配件 {formatMoney(row.partsAmount)}</p>
                                </div>
                              ))}
                              {!machineAnalysis.isLoading && !machineAnalysis.data?.daily.length ? (
                                <p className="text-xs text-[#8f7566]">本期暂无加油或日费用记录。</p>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      ) : null}
                      {detailTab === "overtime" ? (
                        <MachineryOvertimeLedger
                          projectId={selectedProjectId}
                          period={period}
                          machineId={selectedMachineId}
                          active={detailTab === "overtime"}
                          onCreate={() => openDailyOperationDialog(selectedMachineId)}
                        />
                      ) : null}
                      {detailTab === "costs" ? (
                        <MachineryCostWorkspace
                          projectId={selectedProjectId}
                          period={period}
                          machineId={selectedMachineId}
                          active={detailTab === "costs"}
                          onCreate={() => openCostDialog(selectedMachineId)}
                        />
                      ) : null}
                      {detailTab === "maintenance" ? (
                        <div className="space-y-2 text-sm">
                          <p className="text-xs text-[#8f7566]">维保采购与维修保养，作废记录仅供审计。</p>
                          {(machineAnalysis.data?.partsPurchases ?? []).map(row => (
                            <div key={row.id} className="rounded-lg border p-3 text-xs">
                              <p>{row.itemDescription} · {formatMoney(row.amount)}</p>
                              <p className="mt-1 text-[#8f7566]">{row.orderNo} · {formatChinaDate(row.orderedAt)} · {row.hasInvoice ? "有发票" : "无发票"}</p>
                            </div>
                          ))}
                          {!isSuperAdmin ? <p className="text-xs text-[#8f7566]">维修保养档案仅超级管理员可查看。</p> : null}
                          {(detailMaintenance.data ?? [])
                            .filter(row => row.projectId === selectedProjectId && row.assetType === "machine" && row.assetId === selectedMachineId)
                            .map(row => (
                              <div key={row.id} className="rounded-lg border p-3 text-xs">
                                {formatChinaDate(row.occurredAt)} · {row.costCategory === "repair" ? "维修" : "保养"} · {row.serviceProvider || "未登记服务单位"} · {formatMoney(row.amount)} · {machineryStatus(row.status)}
                              </div>
                            ))}
                        </div>
                      ) : null}
                      {detailTab === "settlements" ? (
                        <div className="space-y-2 text-sm">
                          <p className="text-xs text-[#8f7566]">月结历史快照，不在手机端重算已入账金额。</p>
                          {(machineAnalysis.data?.monthly ?? []).map(row => (
                            <div key={row.id} className="rounded-lg border p-3 text-xs">
                              {row.period} · {machineryStatus(row.status)} · 月结应付 {formatMoney(row.machineShareAmount)}
                            </div>
                          ))}
                          {!machineAnalysis.data?.monthly.length ? <p className="text-xs text-[#8f7566]">暂无月结记录。</p> : null}
                        </div>
                      ) : null}
                    </DialogContent>
                  </Dialog>
                  <Card className="border-0 bg-[#f7fbf9] shadow-[0_6px_18px_rgba(71,42,30,.06)]">
                    <CardContent className="p-4">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <h3 className="text-sm font-semibold">
                            本机合同与加班费用
                          </h3>
                          <p className="mt-1 text-[0.6875rem] text-[#638365]">
                            {selectedMachine
                              ? `${selectedMachine.name} · ${period}`
                              : "请选择机械"}
                            ；均按当前生效合同与已保存记录展示。
                          </p>
                        </div>
                        <span className="rounded-lg bg-white px-2.5 py-1 text-xs font-semibold text-[#47754d]">
                          {machineAnalysis.data?.rental
                            ? "合同已匹配"
                            : "待配置合同"}
                        </span>
                      </div>
                      {machineAnalysis.isLoading ? (
                        <p className="py-4 text-center text-xs text-[#638365]">
                          正在核算合同和加班费用…
                        </p>
                      ) : machineAnalysis.data ? (
                        <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                          <div className="rounded-xl bg-white p-3">
                            <p className="text-[#638365]">合同月租</p>
                            <p className="mt-1 font-semibold">
                              {machineAnalysis.data.rental?.monthlyRate == null
                                ? "—"
                                : formatMoney(
                                    machineAnalysis.data.rental.monthlyRate
                                  )}
                            </p>
                            <p className="mt-1 text-[0.625rem] text-[#8f7566]">
                              非月租按合同单价结算
                            </p>
                          </div>
                          <div className="rounded-xl bg-white p-3">
                            <p className="text-[#638365]">日租费用</p>
                            <p className="mt-1 font-semibold">
                              {machineAnalysis.data.rental?.dailyRate == null
                                ? "—"
                                : `${formatMoney(machineAnalysis.data.rental.dailyRate)} / 天`}
                            </p>
                            <p className="mt-1 text-[0.625rem] text-[#8f7566]">
                              月租按本月天数折算
                            </p>
                          </div>
                          <div className="rounded-xl bg-white p-3">
                            <p className="text-[#638365]">本期加班费</p>
                            <p className="mt-1 font-semibold text-[#8a4b25]">
                              {formatMoney(
                                machineAnalysis.data.overtime.operationAmount
                              )}
                            </p>
                            <p className="mt-1 text-[0.625rem] text-[#8f7566]">
                              {formatQuantity(machineAnalysis.data.overtime.hours)}{" "}
                              小时日作业加班
                            </p>
                          </div>
                          <div className="rounded-xl bg-white p-3">
                            <p className="text-[#638365]">独立加班成本</p>
                            <p className="mt-1 font-semibold text-[#8a4b25]">
                              {formatMoney(
                                machineAnalysis.data.overtime.costRecordAmount
                              )}
                            </p>
                            <p className="mt-1 text-[0.625rem] text-[#8f7566]">
                              成本台账加班，不与日作业重复相加
                            </p>
                          </div>
                        </div>
                      ) : (
                        <p className="py-3 text-xs text-[#9c4d27]">
                          暂无法读取本机合同费用。
                        </p>
                      )}
                      <p className="mt-3 text-[0.625rem] leading-4 text-[#8f7566]">
                        租金、加班费仅作合同和成本核对；最终付款仍以审核后的机械月结及付款结算单为准。
                      </p>
                    </CardContent>
                  </Card>
                </TabsContent>
                <TabsContent value="overtime" className="mt-4">
                  <MachineryOvertimeLedger
                    projectId={selectedProjectId}
                    period={period}
                    machineId={selectedMachineId || undefined}
                    active={activeTab === "overtime"}
                    onCreate={() => openDailyOperationDialog()}
                  />
                </TabsContent>
                <TabsContent value="costs" className="mt-4">
                  <MachineryCostWorkspace
                    projectId={selectedProjectId}
                    period={period}
                    machineId={selectedMachineId || undefined}
                    active={activeTab === "costs"}
                    onCreate={() => openCostDialog()}
                  />
                </TabsContent>
                <TabsContent value="settlements" className="mt-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-base font-semibold">月度结算预览</h2>
                      <p className="mt-0.5 text-xs text-[#8f7566]">
                        预览不改变成本台账结算状态
                      </p>
                    </div>
                    {isSuperAdmin ? (
                      <Button
                        size="sm"
                        variant="outline"
                        className="border-[#d7b392] text-[#8a4b25]"
                        disabled={!selectedMachineId}
                        onClick={() => {
                          setRuleDraft({
                            billingType: "monthly",
                            rate: "",
                            overtimeHourlyRate: "0",
                            effectiveFrom: getTodayText(),
                            effectiveTo: "",
                            status: "active",
                          });
                          setRuleDialogOpen(true);
                        }}
                      >
                        <Settings2 className="mr-1 h-4 w-4" />
                        计价规则
                      </Button>
                    ) : null}
                  </div>
                  <Card className="border-0 bg-white shadow-[0_6px_18px_rgba(71,42,30,.06)]">
                    <CardContent className="space-y-4 p-4">
                      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
                        <div>
                          <Label>非月租的合同用量</Label>
                          <Input
                            className="mt-2 border-[#ead9c8] bg-[#fffaf5]"
                            type="number"
                            min="0"
                            value={leaseUsageUnits}
                            onChange={event =>
                              setLeaseUsageUnits(event.target.value)
                            }
                          />
                        </div>
                        <span className="rounded-lg bg-[#f8ead8] px-3 py-2 text-xs text-[#80543d]">
                          {period}
                        </span>
                      </div>
                      {settlement.isLoading ? (
                        <p className="py-6 text-center text-sm text-[#8f7566]">
                          正在核算月度结算预览…
                        </p>
                      ) : settlement.error ? (
                        <div className="rounded-xl bg-[#fff4ea] p-3 text-xs leading-5 text-[#9c4d27]">
                          {getUserFacingErrorMessage(
                            settlement.error,
                            "暂无法生成月度结算预览，请稍后重试"
                          )}
                          <br />
                          请先为当前机械配置生效的合同计价规则。
                        </div>
                      ) : settlement.data ? (
                        <>
                          <div className="rounded-2xl bg-[#3a2117] p-4 text-[#fff7ea]">
                            <p className="text-xs text-[#e8cfb2]">
                              本期结算预览
                            </p>
                            <p className="mt-1 text-2xl font-semibold">
                              {formatMoney(
                                settlement.data.settlement.totalAmount
                              )}
                            </p>
                            <p className="mt-2 text-[0.6875rem] text-[#e8cfb2]">
                              {settlement.data.rule.billingType === "monthly"
                                ? "月租"
                                : settlement.data.rule.billingType === "daily"
                                  ? "日租"
                                  : settlement.data.rule.billingType ===
                                      "hourly"
                                    ? "小时租"
                                    : "历史台班合同"}{" "}
                              · 合同单价{" "}
                              {formatMoney(settlement.data.rule.rate)}
                            </p>
                          </div>
                          <div className="grid grid-cols-2 gap-2 text-xs">
                            <div className="rounded-xl bg-[#fcf8f2] p-3">
                              油料{" "}
                              <p className="mt-1 font-semibold">
                                {formatMoney(
                                  settlement.data.costBreakdown.fuelAmount
                                )}
                              </p>
                            </div>
                            <div className="rounded-xl bg-[#fcf8f2] p-3">
                              加班{" "}
                              <p className="mt-1 font-semibold">
                                {formatMoney(
                                  settlement.data.costBreakdown.overtimeAmount
                                )}
                              </p>
                            </div>
                            <div className="rounded-xl bg-[#fcf8f2] p-3">
                              维修{" "}
                              <p className="mt-1 font-semibold">
                                {formatMoney(
                                  settlement.data.costBreakdown.repairAmount
                                )}
                              </p>
                            </div>
                            <div className="rounded-xl bg-[#fcf8f2] p-3">
                              进退场{" "}
                              <p className="mt-1 font-semibold">
                                {formatMoney(
                                  settlement.data.costBreakdown
                                    .mobilizationAmount
                                )}
                              </p>
                            </div>
                          </div>
                          <p className="text-[0.6875rem] leading-5 text-[#8f7566]">
                            本期纳入 {settlement.data.costRecordCount}{" "}
                            笔未作废成本。最终结算需逐笔完成审核和财务确认。
                          </p>
                        </>
                      ) : null}
                    </CardContent>
                  </Card>
                  {leaseRules.data?.length ? (
                    <Card className="border-0 bg-white shadow-[0_6px_18px_rgba(71,42,30,.06)]">
                      <CardContent className="p-4">
                        <p className="text-sm font-semibold">
                          当前机械计价规则
                        </p>
                        {leaseRules.data.map(rule => (
                          <div
                            key={rule.id}
                            className="mt-3 flex items-center justify-between border-t border-[#f0e4d7] pt-3 text-xs"
                          >
                            <span>
                              {rule.billingType === "monthly"
                                ? "月租"
                                : rule.billingType === "daily"
                                  ? "日租"
                                  : rule.billingType === "hourly"
                                    ? "小时租"
                                    : "历史台班合同"}{" "}
                              · {formatChinaDate(rule.effectiveFrom)}
                            </span>
                            <span
                              className={
                                rule.status === "active"
                                  ? "text-[#47754d]"
                                  : "text-[#8f7566]"
                              }
                            >
                              {formatMoney(rule.rate)} /{" "}
                              {rule.status === "active" ? "生效" : "停用"}
                            </span>
                          </div>
                        ))}
                      </CardContent>
                    </Card>
                  ) : null}
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-semibold">会计月度明细</h2>
                      <p className="mt-0.5 text-xs text-[#8f7566]">
                        机械产值、司机工资、维修、油耗与机械分成
                      </p>
                    </div>
                    {isSuperAdmin ? (
                      <Button
                        size="sm"
                        disabled={!selectedMachineId}
                        className="bg-[#a85f30] text-white hover:bg-[#8e4b22]"
                        onClick={() => {
                          setStatementDraft({
                            driverUserId: selectedMachine?.operatorUserId
                              ? String(selectedMachine.operatorUserId)
                              : "",
                            machineWorkDays: "0",
                            machineOvertimeHours: "0",
                            driverMonthlyWage: "0",
                            driverWorkDays: "0",
                            driverOvertimeHours: "0",
                            signatureName: "",
                            remarks: "",
                          });
                          setStatementDialogOpen(true);
                        }}
                      >
                        <FileClock className="mr-1 h-4 w-4" />
                        生成明细
                      </Button>
                    ) : null}
                  </div>
                  {paymentSettlements.data?.filter(
                    item =>
                      item.period === period &&
                      item.machineId === selectedMachineId
                  ).length ? (
                    <Card className="border-0 bg-[#f7fbf9] shadow-[0_6px_18px_rgba(71,42,30,.06)]">
                      <CardContent className="p-4">
                        <p className="text-sm font-semibold">机械付款状态</p>
                        <p className="mt-1 text-[0.6875rem] text-[#638365]">
                          仅同步查看；收款账户、会计审核和付款登记请在PC“机械管理
                          → 外租机械月结与付款台账”办理。
                        </p>
                        <div className="mt-3 space-y-2">
                          {paymentSettlements.data
                            .filter(
                              item =>
                                item.period === period &&
                                item.machineId === selectedMachineId
                            )
                            .map(item => {
                              const paymentStatus = getMachinePaymentStatus(
                                item.status
                              );
                              return (
                                <div
                                  key={item.id}
                                  className="rounded-xl bg-white p-3 text-xs"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-semibold">
                                      {item.machine?.name ||
                                        `机械 #${item.machineId}`}
                                    </span>
                                    <span
                                      className={`rounded-full px-2 py-0.5 text-[0.625rem] ${paymentStatus.className}`}
                                    >
                                      {paymentStatus.label}
                                    </span>
                                  </div>
                                  <p className="mt-1 text-[#765a49]">
                                    {item.legacyFinalized
                                      ? "历史已付款单：实际金额与余额待核实 · "
                                      : ""}
                                    {item.settlementNo} · 净应付{" "}
                                    {formatMoney(item.netPayableAmount)}
                                    {item.paymentDate
                                      ? ` · 付款日期 ${formatChinaDate(item.paymentDate)}`
                                      : ""}
                                  </p>
                                </div>
                              );
                            })}
                        </div>
                      </CardContent>
                    </Card>
                  ) : null}
                  {monthlyStatements.isLoading ? (
                    <Card className="border-0 bg-white">
                      <CardContent className="p-5 text-center text-sm text-[#8f7566]">
                        正在读取会计月度明细…
                      </CardContent>
                    </Card>
                  ) : null}
                  {!monthlyStatements.isLoading &&
                  !monthlyStatements.data?.length ? (
                    <Card className="border-0 bg-white">
                      <CardContent className="p-6 text-center text-sm text-[#8f7566]">
                        当前项目和期间尚无会计机械明细。选择机械后可生成草稿。
                      </CardContent>
                    </Card>
                  ) : null}
                  {monthlyStatements.data
                    ?.filter(item => item.machineId === selectedMachineId)
                    .map(item => {
                      const status = getMonthlyStatementStatus(item.status);
                      const machine = machines.data?.find(
                        candidate => candidate.id === item.machineId
                      );
                      return (
                        <Card
                          key={item.id}
                          className="border-0 bg-white shadow-[0_6px_18px_rgba(71,42,30,.06)]"
                        >
                          <CardContent className="p-4">
                            <div className="flex items-start justify-between gap-3">
                              <div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <h3 className="text-sm font-semibold">
                                    {machine?.name ?? `机械 #${item.machineId}`}
                                  </h3>
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-[0.625rem] ${status.className}`}
                                  >
                                    {status.label}
                                  </span>
                                </div>
                                <p className="mt-1 text-xs text-[#8f7566]">
                                  司机：{item.driverNameSnapshot || "未分配"} ·{" "}
                                  {item.machineModelSnapshot || "未登记型号"}
                                </p>
                              </div>
                              <p className="text-sm font-semibold text-[#6d3f2b]">
                                {formatMoney(item.machineShareAmount)}
                              </p>
                            </div>
                            <StoredDocumentNumber record={item} />
                            <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-[#fcf8f2] p-3 text-[0.6875rem] text-[#765a49]">
                              <span>
                                总产值：{formatMoney(item.totalOutput)}
                              </span>
                              <span>
                                司机工资：{formatMoney(item.driverTotalWage)}
                              </span>
                              <span>
                                维修 / 油费：{formatMoney(item.repairAmount)} /{" "}
                                {formatMoney(item.fuelAmount)}
                              </span>
                              <span>签字：{item.signatureName || "未签"}</span>
                            </div>
                            {isSuperAdmin ? (
                              <div className="mt-3 flex flex-wrap gap-2">
                                {item.status === "draft" ? (
                                  <Button
                                    size="sm"
                                    className="h-7 bg-[#a85f30] text-xs text-white hover:bg-[#8e4b22]"
                                    onClick={() =>
                                      transitionMonthlyStatement.mutate({
                                        id: item.id,
                                        projectId: selectedProjectId,
                                        nextStatus: "submitted",
                                      })
                                    }
                                  >
                                    提交会计审核
                                  </Button>
                                ) : null}
                                {item.status === "submitted" ? (
                                  <>
                                    <Button
                                      size="sm"
                                      className="h-7 bg-[#47754d] text-xs text-white hover:bg-[#39623e]"
                                      onClick={() =>
                                        transitionMonthlyStatement.mutate({
                                          id: item.id,
                                          projectId: selectedProjectId,
                                          nextStatus: "approved",
                                        })
                                      }
                                    >
                                      审核
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      className="h-7 text-xs text-[#94604a]"
                                      onClick={() =>
                                        transitionMonthlyStatement.mutate({
                                          id: item.id,
                                          projectId: selectedProjectId,
                                          nextStatus: "void",
                                        })
                                      }
                                    >
                                      作废
                                    </Button>
                                  </>
                                ) : null}
                                {item.status === "approved" ? (
                                  <span className="rounded-lg bg-[#eff6f2] px-2.5 py-1.5 text-[0.6875rem] text-[#47754d]">
                                    请在PC付款台账生成结算并登记付款
                                  </span>
                                ) : null}
                              </div>
                            ) : null}
                          </CardContent>
                        </Card>
                      );
                    })}
                </TabsContent>
              </Tabs>
            </>
          )}
        </main>
        <nav className="mobile-bottom-navigation fixed right-0 bottom-0 left-0 z-20 flex w-full max-w-none items-center justify-around border-t border-[#ead9c8] bg-[#fffaf2]/95 px-3 py-2 backdrop-blur print:hidden">
          <button
            className="flex flex-col items-center gap-1 px-3 py-1 text-[#8f7566]"
            onClick={() => navigate("/mobile")}
          >
            <LayoutDashboard className="h-5 w-5" />
            <span className="text-[0.625rem]">工作台</span>
          </button>
          <button className="flex flex-col items-center gap-1 px-3 py-1 text-[#9f582b]">
            <Cog className="h-5 w-5" />
            <span className="text-[0.625rem] font-medium">机械</span>
          </button>
          <button
            className="flex flex-col items-center gap-1 px-3 py-1 text-[#8f7566]"
            onClick={() => navigate("/mobile/profile")}
          >
            <UserRound className="h-5 w-5" />
            <span className="text-[0.625rem]">我的</span>
          </button>
        </nav>

        <Dialog
          open={statementDialogOpen}
          onOpenChange={open =>
            confirmMechanicalClose(open, setStatementDialogOpen)
          }
        >
          <DialogContent className="max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>会计机械月度明细</DialogTitle>
            </DialogHeader>
            <div className="grid gap-3 py-2">
              <div className="rounded-xl bg-[#fcf8f2] p-3 text-xs text-[#765a49]">
                机械：
                {selectedMachine
                  ? `${selectedMachine.name} · ${selectedMachine.code}`
                  : "未选择"}
                　期间：{period}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>机械出勤天数</Label>
                  <Input
                    className="mt-1"
                    type="number"
                    min="0"
                    max="31"
                    step="0.5"
                    value={statementDraft.machineWorkDays}
                    onChange={event =>
                      setStatementDraft(current => ({
                        ...current,
                        machineWorkDays: event.target.value,
                      }))
                    }
                  />
                </div>
                <div>
                  <Label>机械加班（小时）</Label>
                  <Input
                    className="mt-1"
                    type="number"
                    min="0"
                    step="0.5"
                    value={statementDraft.machineOvertimeHours}
                    onChange={event =>
                      setStatementDraft(current => ({
                        ...current,
                        machineOvertimeHours: event.target.value,
                      }))
                    }
                  />
                </div>
                <div>
                  <Label>司机固定月工资</Label>
                  <Input
                    className="mt-1"
                    type="number"
                    min="0"
                    step="0.01"
                    value={statementDraft.driverMonthlyWage}
                    onChange={event =>
                      setStatementDraft(current => ({
                        ...current,
                        driverMonthlyWage: event.target.value,
                      }))
                    }
                  />
                </div>
                <div>
                  <Label>司机出勤天数</Label>
                  <Input
                    className="mt-1"
                    type="number"
                    min="0"
                    max="31"
                    step="0.5"
                    value={statementDraft.driverWorkDays}
                    onChange={event =>
                      setStatementDraft(current => ({
                        ...current,
                        driverWorkDays: event.target.value,
                      }))
                    }
                  />
                </div>
                <div>
                  <Label>司机加班（小时）</Label>
                  <Input
                    className="mt-1"
                    type="number"
                    min="0"
                    step="0.5"
                    value={statementDraft.driverOvertimeHours}
                    onChange={event =>
                      setStatementDraft(current => ({
                        ...current,
                        driverOvertimeHours: event.target.value,
                      }))
                    }
                  />
                </div>
                <div>
                  <Label>签字 / 经办人</Label>
                  <Input
                    className="mt-1"
                    value={statementDraft.signatureName}
                    onChange={event =>
                      setStatementDraft(current => ({
                        ...current,
                        signatureName: event.target.value,
                      }))
                    }
                    placeholder="可选"
                  />
                </div>
              </div>
              <div>
                <Label>备注</Label>
                <Input
                  className="mt-1"
                  value={statementDraft.remarks}
                  onChange={event =>
                    setStatementDraft(current => ({
                      ...current,
                      remarks: event.target.value,
                    }))
                  }
                  placeholder="核对说明或异常原因"
                />
              </div>
              {monthlyStatementPreview.isLoading ? (
                <div className="rounded-xl bg-[#fcf8f2] p-3 text-xs text-[#765a49]">
                  正在按项目真实成本核算…
                </div>
              ) : monthlyStatementPreview.error ? (
                <div className="rounded-xl bg-[#fff4ea] p-3 text-xs text-[#9c4d27]">
                  {getUserFacingErrorMessage(
                    monthlyStatementPreview.error,
                    "暂无法生成会计明细预览，请稍后重试"
                  )}
                </div>
              ) : monthlyStatementPreview.data ? (
                <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#fff7ec] p-3 text-xs text-[#765a49]">
                  <span>
                    机械总产值：
                    <b>
                      {formatMoney(
                        monthlyStatementPreview.data.statement.totalOutput
                      )}
                    </b>
                  </span>
                  <span>
                    司机总工资：
                    <b>
                      {formatMoney(
                        monthlyStatementPreview.data.statement.driverTotalWage
                      )}
                    </b>
                  </span>
                  <span>
                    维修 / 油费：
                    <b>
                      {formatMoney(
                        monthlyStatementPreview.data.statement.repairAmount
                      )}{" "}
                      /{" "}
                      {formatMoney(
                        monthlyStatementPreview.data.statement.fuelAmount
                      )}
                    </b>
                  </span>
                  <span>
                    机械分成：
                    <b>
                      {formatMoney(
                        monthlyStatementPreview.data.statement
                          .machineShareAmount
                      )}
                    </b>
                  </span>
                </div>
              ) : null}
              <p className="rounded-lg bg-[#f9eddf] p-3 text-xs leading-5 text-[#80543d]">
                模板口径：30 天月、每天 10 小时。机械分成按“总产值 − 司机总工资
                − 维修费”五五分成；油耗与油费单独留存审计。
              </p>
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() =>
                  confirmMechanicalClose(false, setStatementDialogOpen)
                }
              >
                取消
              </Button>
              <Button
                className="bg-[#9a5128] hover:bg-[#7e3d1c]"
                disabled={
                  saveMonthlyStatement.isPending ||
                  !monthlyStatementPreview.data
                }
                onClick={() => {
                  if (!assertMechanicalFormScope()) return;
                  saveMonthlyStatement.mutate({
                    machineId: selectedMachineId,
                    projectId: selectedProjectId,
                    period,
                    driverUserId: statementDraft.driverUserId
                      ? Number(statementDraft.driverUserId)
                      : null,
                    machineWorkDays: Number(statementDraft.machineWorkDays),
                    machineOvertimeHours: Number(
                      statementDraft.machineOvertimeHours
                    ),
                    driverMonthlyWage: Number(statementDraft.driverMonthlyWage),
                    driverWorkDays: Number(statementDraft.driverWorkDays),
                    driverOvertimeHours: Number(
                      statementDraft.driverOvertimeHours
                    ),
                    signatureName: statementDraft.signatureName.trim() || null,
                    remarks: statementDraft.remarks.trim() || null,
                  });
                }}
              >
                {saveMonthlyStatement.isPending ? "正在生成…" : "生成草稿"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <Dialog
          open={dailyOperationDialogOpen}
          onOpenChange={open => {
            if (open) setDailyOperationDialogOpen(true);
            else requestDailyOperationClose(resetDailyOperationForm);
          }}
        >
          <DialogContent className="max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>登记机械加班</DialogTitle>
            </DialogHeader>
            <div className="space-y-3">
              <div className="rounded-xl bg-[#fcf8f2] p-3 text-xs text-[#765a49]">
                机械：
                {selectedMachine
                  ? `${selectedMachine.name} · ${selectedMachine.code}`
                  : "未选择"}
                <br />
                加班司机：{selectedMachine?.driverName || "按机械档案未登记"}
                <br />
                本记录仅登记司机加班；金额由服务端按加班小时×小时单价核算，保存后进入审核。
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>加班日期</Label>
                  <Input
                    className="mt-1"
                    type="date"
                    value={dailyOperationDraft.occurredOn}
                    onChange={event =>
                      setDailyOperationDraft(current => ({
                        ...current,
                        occurredOn: event.target.value,
                      }))
                    }
                  />
                </div>
                <div>
                  <Label>加班司机</Label>
                  <Input
                    className="mt-1"
                    value={selectedMachine?.driverName || "未登记"}
                    readOnly
                  />
                </div>
                <div>
                  <Label>加班小时</Label>
                  <Input
                    className="mt-1"
                    type="number"
                    min="0.5"
                    max="24"
                    step="0.5"
                    value={dailyOperationDraft.overtimeHours}
                    onChange={event =>
                      setDailyOperationDraft(current => ({
                        ...current,
                        overtimeHours: event.target.value,
                      }))
                    }
                  />
                </div>
                <div>
                  <Label>加班小时单价（元）</Label>
                  <Input
                    className="mt-1"
                    type="number"
                    min="0"
                    step="0.01"
                    value={dailyOperationDraft.overtimeHourlyRate}
                    onChange={event =>
                      setDailyOperationDraft(current => ({
                        ...current,
                        overtimeHourlyRate: event.target.value,
                      }))
                    }
                  />
                </div>
              </div>
              <div className="rounded-xl bg-[#fff7ec] p-3 text-xs text-[#80543d]">
                预计加班金额：
                {formatMoney(
                  Number(dailyOperationDraft.overtimeHours || 0) *
                    Number(dailyOperationDraft.overtimeHourlyRate || 0)
                )}
              </div>
              <div>
                <Label>备注</Label>
                <Input
                  className="mt-1"
                  maxLength={500}
                  value={dailyOperationDraft.remarks}
                  placeholder="填写加班事由或现场核对说明"
                  onChange={event =>
                    setDailyOperationDraft(current => ({
                      ...current,
                      remarks: event.target.value,
                    }))
                  }
                />
              </div>
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() =>
                  requestDailyOperationClose(resetDailyOperationForm)
                }
              >
                取消
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  if (
                    saveMobileDraft(
                      dailyOperationDraftKey,
                      dailyOperationLocalDraft
                    )
                  )
                    toast.success("机械加班内容已保存到本机草稿，尚未提交审核");
                  else toast.error("本机草稿保存失败，请检查设备存储权限");
                }}
              >
                保存本机草稿
              </Button>
              <Button
                className="bg-[#9a5128] text-white hover:bg-[#7e3d1c]"
                disabled={saveDailyOperation.isPending}
                onClick={submitDailyOperation}
              >
                {saveDailyOperation.isPending ? "正在保存…" : "保存加班记录"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <Dialog
          open={machineDialogOpen}
          onOpenChange={open =>
            confirmMechanicalClose(open, setMachineDialogOpen)
          }
        >
          <DialogContent className="max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>
                {editingMachineId ? "维护机械台账" : "录入机械台账"}
              </DialogTitle>
            </DialogHeader>
            <div className="grid gap-3 py-2">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>机械编号</Label>
                  <Input
                    className="mt-1"
                    value={machineDraft.code}
                    maxLength={64}
                    onChange={event =>
                      setMachineDraft(current => ({
                        ...current,
                        code: event.target.value,
                      }))
                    }
                  />
                </div>
                <div>
                  <Label>机械名称</Label>
                  <Input
                    className="mt-1"
                    value={machineDraft.name}
                    maxLength={128}
                    onChange={event =>
                      setMachineDraft(current => ({
                        ...current,
                        name: event.target.value,
                      }))
                    }
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>产权性质</Label>
                  <Select
                    value={machineDraft.ownership}
                    onValueChange={value =>
                      setMachineDraft(current => ({
                        ...current,
                        ownership: value as typeof current.ownership,
                      }))
                    }
                  >
                    <SelectTrigger className="mt-1">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="owned">公司自有</SelectItem>
                      <SelectItem value="leased">外租机械</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>设备状态</Label>
                  <Select
                    value={machineDraft.status}
                    onValueChange={value =>
                      setMachineDraft(current => ({
                        ...current,
                        status: value as typeof current.status,
                      }))
                    }
                  >
                    <SelectTrigger className="mt-1">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="idle">待命</SelectItem>
                      <SelectItem value="working">作业中</SelectItem>
                      <SelectItem value="repairing">维修中</SelectItem>
                      <SelectItem value="offsite">场外</SelectItem>
                      <SelectItem value="retired">已退场</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div>
                <Label>型号</Label>
                <Input
                  className="mt-1"
                  value={machineDraft.model}
                  maxLength={128}
                  onChange={event =>
                    setMachineDraft(current => ({
                      ...current,
                      model: event.target.value,
                    }))
                  }
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>资产/车牌编号</Label>
                  <Input
                    className="mt-1"
                    value={machineDraft.plateOrAssetNo}
                    maxLength={64}
                    onChange={event =>
                      setMachineDraft(current => ({
                        ...current,
                        plateOrAssetNo: event.target.value,
                      }))
                    }
                  />
                </div>
                <div>
                  <Label>操作员用户 ID</Label>
                  <Input
                    className="mt-1"
                    inputMode="numeric"
                    value={machineDraft.operatorUserId}
                    placeholder="可选"
                    onChange={event =>
                      setMachineDraft(current => ({
                        ...current,
                        operatorUserId: event.target.value,
                      }))
                    }
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>驾驶员姓名</Label>
                  <Input
                    className="mt-1"
                    value={machineDraft.driverName}
                    maxLength={128}
                    placeholder="可选"
                    onChange={event =>
                      setMachineDraft(current => ({
                        ...current,
                        driverName: event.target.value,
                      }))
                    }
                  />
                </div>
                <div>
                  <Label>驾驶员手机</Label>
                  <Input
                    readOnly={Boolean(machineDraft.operatorPersonId)}
                    className="mt-1"
                    inputMode="tel"
                    maxLength={32}
                    value={machineDraft.driverPhone}
                    placeholder="加密保存"
                    onChange={event =>
                      setMachineDraft(current => ({
                        ...current,
                        driverPhone: event.target.value,
                      }))
                    }
                  />
                </div>
              </div>
              <div>
                <Label>
                  {machineDraft.ownership === "leased"
                    ? "出租方"
                    : "外租供应方"}
                </Label>
                <Input
                  className="mt-1"
                  value={machineDraft.supplierName}
                  maxLength={200}
                  placeholder={
                    machineDraft.ownership === "leased"
                      ? "外租必填"
                      : "自有机械可留空"
                  }
                  onChange={event =>
                    setMachineDraft(current => ({
                      ...current,
                      supplierName: event.target.value,
                    }))
                  }
                />
              </div>
              {machineDraft.ownership === "leased" ? (
                <div className="space-y-3 rounded-xl border border-[#e7c8a5] bg-[#fff7ec] p-3">
                  <p className="text-xs font-semibold text-[#83502f]">
                    外租合同与租金
                  </p>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label>计费方式</Label>
                      <Select
                        value={machineDraft.leaseBillingType}
                        onValueChange={value =>
                          setMachineDraft(current => ({
                            ...current,
                            leaseBillingType:
                              value as typeof current.leaseBillingType,
                          }))
                        }
                      >
                        <SelectTrigger className="mt-1">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="monthly">月租</SelectItem>
                          <SelectItem value="daily">日租</SelectItem>
                          <SelectItem value="hourly">小时租</SelectItem>
                          <SelectItem value="shift">台班</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label>租金（元）</Label>
                      <Input
                        className="mt-1"
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={machineDraft.leaseRate}
                        onChange={event =>
                          setMachineDraft(current => ({
                            ...current,
                            leaseRate: event.target.value,
                          }))
                        }
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label>起租日期</Label>
                      <Input
                        className="mt-1"
                        type="date"
                        value={machineDraft.leaseStartDate}
                        onChange={event =>
                          setMachineDraft(current => ({
                            ...current,
                            leaseStartDate: event.target.value,
                          }))
                        }
                      />
                    </div>
                    <div>
                      <Label>截止日期</Label>
                      <Input
                        className="mt-1"
                        type="date"
                        min={machineDraft.leaseStartDate || undefined}
                        value={machineDraft.leaseEndDate}
                        onChange={event =>
                          setMachineDraft(current => ({
                            ...current,
                            leaseEndDate: event.target.value,
                          }))
                        }
                      />
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() =>
                  confirmMechanicalClose(false, setMachineDialogOpen)
                }
              >
                取消
              </Button>
              <Button
                className="bg-[#9a5128] hover:bg-[#7e3d1c]"
                disabled={
                  saveMachine.isPending ||
                  (machineDraft.ownership === "leased" &&
                    (!machineDraft.supplierName ||
                      !machineDraft.leaseRate ||
                      !machineDraft.leaseStartDate))
                }
                onClick={submitMachine}
              >
                {saveMachine.isPending ? "正在保存…" : "保存台账"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <Dialog
          open={ruleDialogOpen}
          onOpenChange={open => confirmMechanicalClose(open, setRuleDialogOpen)}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>新增机械计价规则</DialogTitle>
            </DialogHeader>
            <div className="grid gap-3 py-2">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>计价方式</Label>
                  <Select
                    value={ruleDraft.billingType}
                    onValueChange={value =>
                      setRuleDraft(current => ({
                        ...current,
                        billingType: value as typeof current.billingType,
                      }))
                    }
                  >
                    <SelectTrigger className="mt-1">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="monthly">月租</SelectItem>
                      <SelectItem value="daily">日租</SelectItem>
                      <SelectItem value="hourly">小时租</SelectItem>
                      <SelectItem value="shift">台班</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>合同单价</Label>
                  <Input
                    className="mt-1"
                    type="number"
                    min="0"
                    value={ruleDraft.rate}
                    onChange={event =>
                      setRuleDraft(current => ({
                        ...current,
                        rate: event.target.value,
                      }))
                    }
                  />
                </div>
              </div>
              <div>
                <Label>加班小时单价</Label>
                <Input
                  className="mt-1"
                  type="number"
                  min="0"
                  value={ruleDraft.overtimeHourlyRate}
                  onChange={event =>
                    setRuleDraft(current => ({
                      ...current,
                      overtimeHourlyRate: event.target.value,
                    }))
                  }
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>生效日期</Label>
                  <Input
                    className="mt-1"
                    type="date"
                    value={ruleDraft.effectiveFrom}
                    onChange={event =>
                      setRuleDraft(current => ({
                        ...current,
                        effectiveFrom: event.target.value,
                      }))
                    }
                  />
                </div>
                <div>
                  <Label>截止日期</Label>
                  <Input
                    className="mt-1"
                    type="date"
                    value={ruleDraft.effectiveTo}
                    onChange={event =>
                      setRuleDraft(current => ({
                        ...current,
                        effectiveTo: event.target.value,
                      }))
                    }
                  />
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => confirmMechanicalClose(false, setRuleDialogOpen)}
              >
                取消
              </Button>
              <Button
                className="bg-[#9a5128] hover:bg-[#7e3d1c]"
                disabled={saveRule.isPending}
                onClick={submitRule}
              >
                {saveRule.isPending ? "正在保存…" : "保存规则"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <Dialog
          open={costDialogOpen}
          onOpenChange={open => {
            if (open) setCostDialogOpen(true);
            else requestCostClose(resetCostForm);
          }}
        >
          <DialogContent className="max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>费用录入</DialogTitle>
            </DialogHeader>
            <div className="grid gap-3 py-2">
              <div className="rounded-xl bg-[#fcf8f2] p-3 text-xs text-[#765a49]">
                设备：
                {selectedMachine
                  ? `${selectedMachine.name} · ${selectedMachine.code}`
                  : "未选择"}
                <br />
                金额由系统按数量 × 单价核算，费用照片将自动写入工程水印。
              </div>
              <div>
                <Label>费用名称（必填）</Label>
                <Input
                  className="mt-1"
                  maxLength={128}
                  value={costDraft.costName}
                  placeholder="例如：液压油、发动机维修"
                  onChange={event =>
                    setCostDraft(current => ({
                      ...current,
                      costName: event.target.value,
                    }))
                  }
                />
              </div>
              <div>
                <Label>费用类别</Label>
                <Select
                  value={costDraft.costType}
                  onValueChange={value =>
                    setCostDraft(current => ({
                      ...current,
                      costType: value as typeof current.costType,
                    }))
                  }
                >
                  <SelectTrigger className="mt-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="fuel">油料</SelectItem>
                    <SelectItem value="repair">维修</SelectItem>
                    <SelectItem value="overtime">加班</SelectItem>
                    <SelectItem value="mobilization">进退场</SelectItem>
                    <SelectItem value="other">其他</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>数量</Label>
                  <Input
                    className="mt-1"
                    type="number"
                    min="0"
                    step="0.001"
                    value={costDraft.quantity}
                    onChange={event =>
                      setCostDraft(current => ({
                        ...current,
                        quantity: event.target.value,
                      }))
                    }
                    placeholder="例如：1"
                  />
                </div>
                <div>
                  <Label>单价（元）</Label>
                  <Input
                    className="mt-1"
                    type="number"
                    min="0"
                    step="0.01"
                    value={costDraft.unitPrice}
                    onChange={event =>
                      setCostDraft(current => ({
                        ...current,
                        unitPrice: event.target.value,
                      }))
                    }
                    placeholder="例如：700"
                  />
                </div>
              </div>
              <div>
                <Label>发生时间</Label>
                <Input
                  className="mt-1"
                  type="datetime-local"
                  value={costDraft.occurredAt}
                  onChange={event =>
                    setCostDraft(current => ({
                      ...current,
                      occurredAt: event.target.value,
                    }))
                  }
                />
              </div>
              <div>
                <Label>备注</Label>
                <Input
                  className="mt-1"
                  maxLength={500}
                  value={costDraft.remarks}
                  onChange={event =>
                    setCostDraft(current => ({
                      ...current,
                      remarks: event.target.value,
                    }))
                  }
                  placeholder="可填写维修部位、供应商、票据或现场说明"
                />
              </div>
              <div>
                <Label>费用水印照片</Label>
                {costCameraOpen ? (
                  <div className="mt-1 overflow-hidden rounded-xl border border-[#c9956e] bg-[#261914]">
                    <video
                      ref={costCameraVideoRef}
                      className="aspect-[4/3] w-full bg-black object-cover"
                      autoPlay
                      playsInline
                      muted
                    />
                    <div className="grid grid-cols-2 gap-2 p-2">
                      <Button
                        type="button"
                        variant="outline"
                        className="border-[#d9b997] bg-white text-[#7a4728]"
                        onClick={stopCostCamera}
                      >
                        取消拍照
                      </Button>
                      <Button
                        type="button"
                        className="bg-[#a85f30] text-white hover:bg-[#8e4b22]"
                        onClick={captureCostPhoto}
                      >
                        <Camera className="mr-1 h-4 w-4" />
                        确认拍照
                      </Button>
                    </div>
                  </div>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    className="mt-1 h-11 w-full border-dashed border-[#c9956e] bg-[#fff8ef] text-[#8a4b25] hover:bg-[#f8ead8]"
                    onClick={() => void startCostCamera()}
                  >
                    <Camera className="mr-2 h-4 w-4" />
                    打开后置相机拍照
                  </Button>
                )}
                <p className="mt-1 text-[0.6875rem] leading-5 text-[#8f7566]">
                  仅支持现场直拍，不提供本地相册选择。照片将自动写入项目、时间、定位、操作人和防伪编号后归档。
                </p>
                {costPhotoPreview ? (
                  <div className="mt-2">
                    <img
                      src={costPhotoPreview}
                      alt="待归档费用照片预览"
                      className="max-h-40 w-full rounded-lg border border-[#ead9c8] object-cover"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="mt-1 h-7 px-2 text-xs text-[#8a4b25]"
                      onClick={() => void startCostCamera()}
                    >
                      <Camera className="mr-1 h-3.5 w-3.5" />
                      重新拍摄
                    </Button>
                  </div>
                ) : null}
              </div>
              <p className="rounded-lg bg-[#f9eddf] p-3 text-xs leading-5 text-[#80543d]">
                保存前自动核对当前项目、机械及北京时间同日相近费用，数量、单价和金额按两位比较；发现疑似记录先核对，不要连续提交。
                {costDraft.costType === "fuel" && "油料保存后自动归入柴油管理，不另行重录。"}
                费用保存后进入原有审核与财务结算流程；水印照片若已直拍则与该费用记录安全关联。
              </p>
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => requestCostClose(resetCostForm)}
              >
                取消
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  if (saveMobileDraft(costDraftKey, costLocalDraft))
                    toast.success(
                      "机械费用文字内容已保存到本机草稿；照片需重新拍摄"
                    );
                  else toast.error("本机草稿保存失败，请检查设备存储权限");
                }}
              >
                保存本机草稿
              </Button>
              <Button
                className="bg-[#9a5128] hover:bg-[#7e3d1c]"
                disabled={
                  saveCost.isPending ||
                  evidenceUpload.isPending ||
                  costCameraOpen
                }
                onClick={() => void submitCost()}
              >
                {saveCost.isPending || evidenceUpload.isPending
                  ? "正在归档…"
                  : "保存费用"}
              </Button>
            </DialogFooter>
            {saveCost.confirmationDialog}
          </DialogContent>
        </Dialog>
        <Dialog
          open={contactDialogOpen}
          onOpenChange={open =>
            confirmMechanicalClose(open, setContactDialogOpen)
          }
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>维护机械联系人</DialogTitle>
            </DialogHeader>
            <div className="grid gap-3 py-2">
              <div className="rounded-xl bg-[#fcf8f2] p-3 text-xs text-[#765a49]">
                设备：
                {selectedMachine
                  ? `${selectedMachine.name} · ${selectedMachine.code}`
                  : "未选择"}
                <br />
                操作员姓名：{selectedMachine?.operatorName || "未绑定系统账号"}
              </div>
              <div>
                <Label>操作员人员档案</Label>
                <PersonnelResourceSelect
                  projectId={selectedProjectId}
                  role="operator"
                  value={
                    machineDraft.operatorPersonId
                      ? Number(machineDraft.operatorPersonId)
                      : null
                  }
                  fallbackLabel={machineDraft.driverName}
                  onChange={person =>
                    setMachineDraft(current => ({
                      ...current,
                      operatorPersonId: person ? String(person.id) : "",
                      operatorUserId: person?.userId
                        ? String(person.userId)
                        : "",
                      driverName: person?.name ?? "",
                      driverPhone: "",
                    }))
                  }
                />
              </div>
              <div>
                <Label>驾驶员姓名</Label>
                <Input
                  readOnly={Boolean(machineDraft.operatorPersonId)}
                  className="mt-1"
                  maxLength={128}
                  value={machineDraft.driverName}
                  onChange={event =>
                    setMachineDraft(current => ({
                      ...current,
                      driverName: event.target.value,
                    }))
                  }
                  placeholder="实际驾驶员姓名"
                />
              </div>
              <div>
                <Label>驾驶员手机</Label>
                <Input
                  readOnly={Boolean(machineDraft.operatorPersonId)}
                  className="mt-1"
                  inputMode="tel"
                  maxLength={32}
                  value={machineDraft.driverPhone}
                  onChange={event =>
                    setMachineDraft(current => ({
                      ...current,
                      driverPhone: event.target.value,
                    }))
                  }
                  placeholder="仅已授权项目可见，加密保存"
                />
              </div>
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() =>
                  confirmMechanicalClose(false, setContactDialogOpen)
                }
              >
                取消
              </Button>
              <Button
                className="bg-[#9a5128] hover:bg-[#7e3d1c]"
                disabled={saveMachine.isPending}
                onClick={submitMachine}
              >
                {saveMachine.isPending ? "正在保存…" : "保存联系人"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        {costEditTarget && costEditTarget.projectId === selectedProjectId && costEditTarget.machineId === selectedMachineId ? (
          <MachineCostEditDialog key={`${costEditTarget.projectId}:${costEditTarget.machineId}:${costEditTarget.id}`} target={costEditTarget} onClose={() => setCostEditTarget(null)} />
        ) : null}
        <MachineLeaseStatusDialog
          projectId={selectedProjectId}
          machine={leaseMachine}
          open={Boolean(leaseMachine)}
          onOpenChange={open => {
            if (!open) setLeaseMachine(null);
          }}
          onSaved={async () => {
            await Promise.all([
              leaseStatusPeriods.refetch(),
              settlement.refetch(),
              machineAnalysis.refetch(),
              machines.refetch(),
            ]);
          }}
        />
        <MachinerySummaryPrintDialog
          open={machineryPrintOpen}
          onOpenChange={setMachineryPrintOpen}
          projectId={selectedProjectId}
          projectName={
            projectOptions.data?.find(item => item.id === selectedProjectId)
              ?.name ?? "—"
          }
          period={period}
        />
      </div>
    </div>
  );
}
