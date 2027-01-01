import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { getBusinessStatusLabel } from "@/components/BusinessStatusBadge";
import { CurrentFilterPrintActions } from "@/components/CurrentFilterPrintActions";
import { escapePrintHtml, openA4LandscapePrintDocument } from "@/lib/a4Print";
import { PRINT_PREVIEW_TABLE_FIT_CLASS } from "@/components/PrintPreviewDialogLayout";
import {
  TRANSPORT_FREIGHT_PRINT_COLUMN_WIDTHS,
  printColumnGroup,
} from "@/lib/reportPrintLayout";
import { formatChinaDateTime } from "@/lib/businessTime";
import { formatTransportBusinessDate, formatTransportBusinessDateRange, formatTransportBusinessMonthRange, TRANSPORT_BUSINESS_DAY_NOTICE } from "@/lib/transportBusinessTime";
import { formatAmount, formatQuantity } from "@shared/numberFormat";
import { getUserFacingErrorMessage } from "@/lib/userFacingError";
import { ProtectedImagePreview } from "@/components/ProtectedImagePreview";
import {
  FinancePagination,
  useFinancePagination,
} from "@/components/FinanceWorkspaceNavigation";
import {
  transportNetAmount,
  transportSettlementLabel,
  transportVisibleTrips,
} from "@/lib/transportWorkspace";
import {
  BarChart3,
  MapPinned,
  Printer,
  ReceiptText,
  Truck,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import {
  getCardValidationStatusLabel,
  getSafeCardValidationReason,
} from "../../../shared/domain";

export type TransportLedgerFilter = {
  periodMode: string;
  date: string;
  month: string;
  dateFrom: string;
  dateTo: string;
  vehicleId: string;
  status: string;
  routePresetId: string;
};

type Props = {
  focusTripId?: number;
  filter: TransportLedgerFilter;
  onFilterChange: (next: TransportLedgerFilter) => void;
  trips: any[];
  vehicles: any[];
  routePresets: any[];
  loading: boolean;
  projectName: string;
  onTransition: (
    id: number,
    nextStatus: "submitted" | "verified" | "settled" | "void",
    reviewRemarks?: string,
    reviewConfirmed?: boolean
  ) => void;
  onBatchVerify?: () => void;
  active?: boolean;
  canReview?: boolean;
  canCreateSettlement?: boolean;
  canDirectSettle?: boolean;
  onCreateSettlement?: (trip: any) => void;
  reviewMode?: boolean;
  reviewView?: "all" | "pending" | "exceptions";
  onReviewViewChange?: (view: "all" | "pending" | "exceptions") => void;
  transitionPending: boolean;
  onExport: (
    headers: string[],
    rows: Array<Array<string | number | null | undefined>>
  ) => void;
};

const statusLabel = new Proxy<Record<string, string>>(
  {
    draft: "草稿",
    submitted: "待核验",
    verified: "已核验",
    settled: "已结算",
    void: "已作废",
  },
  {
    get: (labels, status) =>
      typeof status === "string"
        ? (labels[status] ?? getBusinessStatusLabel(status))
        : undefined,
  }
);
const ownershipLabel: Record<string, string> = {
  owned: "公司自有",
  leased: "外租车辆",
  trip_settlement: "渣土车运单计费",
};
const dateTime = (value: Date | string | number | null | undefined) =>
  formatChinaDateTime(value, "未记录");
const money = (value: unknown) => formatAmount(value as string | number | null | undefined);
const decimal = (value: unknown) => formatQuantity(value as string | number | null | undefined);
const isNfcSingleScanClosed = (trip: any) =>
  Boolean(
    trip.invoiceMode === "nfc_card" && trip.routeSnapshot?.nfcSingleScanClosed
  );
const isNfcUnloadOnlyClosed = (trip: any) =>
  Boolean(
    trip.invoiceMode === "nfc_card" && trip.routeSnapshot?.unloadOnlyCardClose
  );
const progressLabel = (trip: any) => {
  if (trip.status === "void") return "已作废";
  if (trip.status === "settled")
    return trip.legacyUnlinkedSettled
      ? "历史结算 · 付款未确认"
      : "已核定结算 · 非付款状态";
  if (trip.status === "verified") return "已核验 · 待生成结算单";
  if (isNfcSingleScanClosed(trip)) return "单次刷卡闭环 · 待核验";
  if (isNfcUnloadOnlyClosed(trip)) return "卸土补刷卡闭环 · 待核验";
  if (trip.unloadConfirmedAt) return "已卸土 · 待核验";
  if (trip.loadConfirmedAt || trip.startAt) return "已发票 · 运输中";
  return "待开票";
};
const invoiceTypeLabel = (trip: any) =>
  trip.invoiceMode === "plate_photo" ? "拍照发票" : "刷卡发票";
const invoiceTypeTone = (trip: any) =>
  trip.invoiceMode === "plate_photo"
    ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-50"
    : "bg-sky-50 text-sky-700 hover:bg-sky-50";
const cardEventSummary = (event: any) => {
  const reason = getSafeCardValidationReason(event.validationReason);
  return `地点 ${event.siteName || "未登记"} · 确认管理员 ${event.operatorName || "未登记"} · 设备 ${event.deviceId || "未登记"}${reason ? ` · ${reason}` : ""}`;
};

/** PC 端运输台账仅显示业务地址，绝不输出装卸坐标经纬度。 */
export default function TransportTripLedger({
  filter,
  onFilterChange,
  trips: sourceTrips,
  vehicles,
  routePresets,
  loading,
  projectName,
  onTransition,
  onBatchVerify = () => undefined,
  transitionPending,
  onExport,
  active = true,
  canReview = true,
  canCreateSettlement = true,
  canDirectSettle = false,
  onCreateSettlement,
  reviewMode = false,
  reviewView = "pending",
  onReviewViewChange,
  focusTripId,
}: Props) {
  const [selectedTrip, setSelectedTrip] = useState<any | null>(null);
  const [reviewConfirmed, setReviewConfirmed] = useState(false);
  const trips = useMemo(
    () => transportVisibleTrips(sourceTrips, filter.status),
    [sourceTrips, filter.status]
  );
  const pagination = useFinancePagination(
    trips,
    JSON.stringify([filter, reviewView, projectName])
  );
  const selectTrip = (trip: any) => {
    setSelectedTrip(trip);
    setReviewConfirmed(false);
  };
  const [freightPrintOpen, setFreightPrintOpen] = useState(false);
  useEffect(() => {
    setSelectedTrip((current: any) =>
      current
        ? (sourceTrips.find(trip => trip.id === current.id) ?? null)
        : null
    );
  }, [sourceTrips]);
  const openedFocus = useRef<number | null>(null);
  useEffect(() => {
    if (!focusTripId) { openedFocus.current = null; return; }
    if (openedFocus.current === focusTripId) return;
    const trip = sourceTrips.find(row => row.id === focusTripId);
    if (trip) { openedFocus.current = focusTripId; setSelectedTrip(trip); setReviewConfirmed(false); }
  }, [focusTripId, sourceTrips]);
  const activeTrips = trips;
  const overview = useMemo(
    () => ({
      tripCount: activeTrips.length,
      volume: activeTrips.reduce(
        (sum, item) => sum + Number(item.volumeCubicMeters ?? 0),
        0
      ),
      gross: activeTrips.reduce(
        (sum, item) => sum + Number(item.calculatedAmount ?? 0),
        0
      ),
      fuel: activeTrips.reduce(
        (sum, item) => sum + Number(item.fuelDeductionAmount ?? 0),
        0
      ),
      net: activeTrips.reduce((sum, item) => sum + transportNetAmount(item), 0),
      pending: activeTrips.filter(item =>
        ["draft", "submitted", "verified"].includes(item.status)
      ).length,
    }),
    [activeTrips]
  );
  const vehicleSummaries = useMemo(() => {
    const rows = new Map<
      number,
      {
        vehicleId: number;
        plateNo: string;
        driverName: string;
        tripCount: number;
        volume: number;
        gross: number;
        fuel: number;
        net: number;
        settled: number;
        pending: number;
      }
    >();
    activeTrips.forEach(item => {
      const current = rows.get(item.vehicleId) ?? {
        vehicleId: item.vehicleId,
        plateNo: item.vehiclePlateNo ?? `车辆 #${item.vehicleId}`,
        driverName: item.vehicle?.driverName ?? "未登记",
        tripCount: 0,
        volume: 0,
        gross: 0,
        fuel: 0,
        net: 0,
        settled: 0,
        pending: 0,
      };
      current.tripCount += 1;
      current.volume += Number(item.volumeCubicMeters ?? 0);
      current.gross += Number(item.calculatedAmount ?? 0);
      current.fuel += Number(item.fuelDeductionAmount ?? 0);
      current.net += transportNetAmount(item);
      if (item.status === "settled") current.settled += 1;
      else current.pending += 1;
      rows.set(item.vehicleId, current);
    });
    return Array.from(rows.values()).sort(
      (a, b) =>
        b.tripCount - a.tripCount || a.plateNo.localeCompare(b.plateNo, "zh-CN")
    );
  }, [activeTrips]);
  const periodDescription =
    filter.periodMode === "day"
      ? formatTransportBusinessDateRange(filter.date, filter.date)
      : filter.periodMode === "month"
        ? formatTransportBusinessMonthRange(filter.month)
        : filter.periodMode === "custom"
          ? formatTransportBusinessDateRange(filter.dateFrom, filter.dateTo)
          : "全部历史";
  /** “全部状态”打印仍默认排除作废单；若管理员明确筛选“已作废”，则只打印作废单，避免作废金额混入正常运费。 */
  const printableTrips = trips;
  const printOverview = useMemo(
    () =>
      printableTrips.reduce(
        (current, item) => {
          current.gross += Number(item.calculatedAmount ?? 0);
          current.fuel += Number(item.fuelDeductionAmount ?? 0);
          current.net += transportNetAmount(item);
          current.volume += Number(item.volumeCubicMeters ?? 0);
          current.vehicleIds.add(item.vehicleId);
          return current;
        },
        { gross: 0, fuel: 0, net: 0, volume: 0, vehicleIds: new Set<number>() }
      ),
    [printableTrips]
  );
  const summaryRows = useMemo(() => {
    const grouped = new Map<
      string,
      {
        date: string;
        plateNo: string;
        route: string;
        tripCount: number;
        volume: number;
        gross: number;
        fuel: number;
        net: number;
      }
    >();
    printableTrips.forEach(item => {
      const date = formatTransportBusinessDate(item.startAt);
      const plateNo = item.vehiclePlateNo ?? `车辆 #${item.vehicleId}`;
      const route = `${item.loadLocation?.name || "未设置"} → ${item.unloadLocation?.name || "未设置"}`;
      const key = `${date}\u0000${plateNo}\u0000${route}`;
      const current = grouped.get(key) ?? {
        date,
        plateNo,
        route,
        tripCount: 0,
        volume: 0,
        gross: 0,
        fuel: 0,
        net: 0,
      };
      current.tripCount += 1;
      current.volume += Number(item.volumeCubicMeters ?? 0);
      current.gross += Number(item.calculatedAmount ?? 0);
      current.fuel += Number(item.fuelDeductionAmount ?? 0);
      current.net += transportNetAmount(item);
      grouped.set(key, current);
    });
    return Array.from(grouped.values()).sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.plateNo.localeCompare(b.plateNo, "zh-CN") ||
        a.route.localeCompare(b.route, "zh-CN")
    );
  }, [printableTrips]);
  const selectedVehicleLabel =
    filter.vehicleId === "all"
      ? "全部车辆"
      : (vehicles.find(vehicle => String(vehicle.id) === filter.vehicleId)
          ?.plateNo ?? "已选车辆");
  const selectedRouteLabel =
    filter.routePresetId === "all"
      ? "全部路线"
      : `路线 #${filter.routePresetId}`;
  const selectedStatusLabel =
    filter.status === "all"
      ? "全部状态（不含作废）"
      : getBusinessStatusLabel(filter.status);
  const update = (patch: Partial<TransportLedgerFilter>) =>
    onFilterChange({ ...filter, ...patch });
  const canTransition = (trip: any, next: string) =>
    (next === "submitted" && trip.status === "draft") ||
    (next === "verified" &&
      canReview &&
      trip.status === "submitted" &&
      !trip.settlementId) ||
    (next === "settled" &&
      canDirectSettle &&
      trip.vehicle?.ownership !== "trip_settlement" &&
      trip.status === "verified") ||
    (next === "void" &&
      canReview &&
      !trip.settlementId &&
      ["draft", "submitted", "verified"].includes(trip.status));
  const batchVerifyCandidates = useMemo(
    () => trips.filter(trip => canTransition(trip, "verified")),
    [trips, canReview]
  );
  const tripStatusVisualRules = useMemo(
    () =>
      pagination.pageRows
        .map((trip, index) => {
          const row = `.transport-trip-ledger-card .transport-trip-table tbody > tr:nth-child(${index + 1})`;
          if (trip.status === "verified" || trip.status === "settled") {
            return `${row} > td:nth-child(8) > div > :nth-child(2) { background:#e8f5ea !important; border-color:#8bc698 !important; color:#23713b !important; } ${row} > td:last-child button:nth-child(2) { background:#2f8051 !important; color:#fff !important; }`;
          }
          if (trip.status === "submitted") {
            return `${row} > td:nth-child(8) > div > :nth-child(2) { background:#fff4df !important; border-color:#e5ba6c !important; color:#a45a0d !important; } ${row} > td:last-child button:nth-child(2) { background:#2f8051 !important; color:#fff !important; }`;
          }
          if (trip.status === "draft") {
            return `${row} > td:nth-child(8) > div > :nth-child(2) { background:#fff4df !important; border-color:#e5ba6c !important; color:#a45a0d !important; } ${row} > td:last-child button:nth-child(2) { background:#c97816 !important; color:#fff !important; }`;
          }
          return "";
        })
        .filter(Boolean)
        .join("\n"),
    [pagination.pageRows]
  );
  const printFreightStatement = () => {
    if (!printableTrips.length) return;
    const rows = printableTrips
      .map(
        (item, index) =>
          `<tr><td class="center">${index + 1}</td><td>${escapePrintHtml(dateTime(item.startAt))}</td><td>${escapePrintHtml(item.vehiclePlateNo)}</td><td>${escapePrintHtml(item.tripNo)}</td><td>${escapePrintHtml(`${item.loadLocation?.name || "未设置"} → ${item.unloadLocation?.name || "未设置"}`)}</td><td class="right">${escapePrintHtml(decimal(item.volumeCubicMeters))}</td><td class="right">${escapePrintHtml(decimal(item.actualDistanceKm))} 公里</td><td class="right">¥${escapePrintHtml(money(item.calculatedUnitPrice))}</td><td class="right">¥${escapePrintHtml(money(item.calculatedAmount))}</td><td class="right">¥${escapePrintHtml(money(item.fuelDeductionAmount))}</td><td class="right">¥${escapePrintHtml(money(transportNetAmount(item)))}</td><td class="center">${escapePrintHtml(getBusinessStatusLabel(item.status))}</td></tr>`
      )
      .join("");
    try {
      openA4LandscapePrintDocument({
        title: "运输运费明细表",
        bodyHtml: `<h1>运输运费明细表</h1><p class="sub">项目：${escapePrintHtml(projectName)}　|　期间：${escapePrintHtml(periodDescription)}　|　车牌：${escapePrintHtml(selectedVehicleLabel)}</p><p class="sub">路线：${escapePrintHtml(selectedRouteLabel)}　|　状态：${escapePrintHtml(selectedStatusLabel)}　|　生成时间：${escapePrintHtml(formatChinaDateTime(new Date()))}</p><hr class="rule"><table>${printColumnGroup(TRANSPORT_FREIGHT_PRINT_COLUMN_WIDTHS)}<thead><tr><th>序号</th><th>业务时间</th><th>车牌</th><th>运单号</th><th>运输路线</th><th>方量（方）</th><th>里程（公里）</th><th>运价</th><th>应付运费</th><th>柴油扣款</th><th>净额</th><th>状态</th></tr></thead><tbody>${rows}<tr class="summary"><td colspan="5">合计：运单趟数 ${printableTrips.length} 趟，去重车辆数 ${printOverview.vehicleIds.size} 辆</td><td class="right">${escapePrintHtml(decimal(printOverview.volume))}</td><td>—</td><td>—</td><td class="right">¥${escapePrintHtml(money(printOverview.gross))}</td><td class="right">¥${escapePrintHtml(money(printOverview.fuel))}</td><td class="right">¥${escapePrintHtml(money(printOverview.net))}</td><td>—</td></tr></tbody></table><div class="footer"><span>制表人：________________</span><span>审核人：________________</span></div>`,
      });
    } catch (error) {
      alert(getUserFacingErrorMessage(error, "无法打开运输打印页，请稍后重试"));
    }
  };
  const printTransportSummary = () => {
    if (!printableTrips.length) return;
    const totals = summaryRows.reduce(
      (current, row) => ({
        tripCount: current.tripCount + row.tripCount,
        volume: current.volume + row.volume,
        gross: current.gross + row.gross,
        fuel: current.fuel + row.fuel,
        net: current.net + row.net,
      }),
      { tripCount: 0, volume: 0, gross: 0, fuel: 0, net: 0 }
    );
    const rows = summaryRows
      .map(
        (row, index) =>
          `<tr><td class="center">${index + 1}</td><td>${escapePrintHtml(row.date)}</td><td>${escapePrintHtml(row.plateNo)}</td><td>${escapePrintHtml(row.route)}</td><td class="right">${row.tripCount}</td><td class="right">${escapePrintHtml(decimal(row.volume))}</td><td class="right">¥${escapePrintHtml(money(row.gross))}</td><td class="right">¥${escapePrintHtml(money(row.fuel))}</td><td class="right">¥${escapePrintHtml(money(row.net))}</td></tr>`
      )
      .join("");
    try {
      openA4LandscapePrintDocument({
        title: "运输台帐汇总表",
        bodyHtml: `<h1>运输台帐汇总表</h1><p class="sub">项目：${escapePrintHtml(projectName)}　|　期间：${escapePrintHtml(periodDescription)}　|　车辆：${escapePrintHtml(selectedVehicleLabel)}</p><p class="sub">路线：${escapePrintHtml(selectedRouteLabel)}　|　状态：${escapePrintHtml(selectedStatusLabel)}　|　按北京时间日期、车辆、线路归并　|　生成时间：${escapePrintHtml(formatChinaDateTime(new Date()))}</p><hr class="rule"><table><thead><tr><th>序号</th><th>运输日期</th><th>车辆</th><th>运输线路</th><th>趟次</th><th>方量（方）</th><th>总运费</th><th>柴油扣款</th><th>净结算</th></tr></thead><tbody>${rows}<tr class="summary"><td colspan="4">合计：汇总 ${summaryRows.length} 组，运单 ${totals.tripCount} 趟</td><td class="right">${totals.tripCount}</td><td class="right">${escapePrintHtml(decimal(totals.volume))}</td><td class="right">¥${escapePrintHtml(money(totals.gross))}</td><td class="right">¥${escapePrintHtml(money(totals.fuel))}</td><td class="right">¥${escapePrintHtml(money(totals.net))}</td></tr></tbody></table><div class="footer"><span>制表人：________________</span><span>审核人：________________</span></div>`,
      });
    } catch (error) {
      alert(getUserFacingErrorMessage(error, "无法打开运输汇总打印页，请稍后重试"));
    }
  };

  return (
    <>
      <style>{tripStatusVisualRules}</style>
      <Card className="transport-trip-ledger-card w-full border-[#d8e3e0] shadow-sm">
        <CardHeader className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold tracking-[0.12em] text-[#467067]">
                运输调度 · 核验与结算全台账
              </p>
              <CardTitle className="mt-1 text-base">
                车辆趟次、费用、核验与结算
              </CardTitle>
              <CardDescription className="mt-1">
                当前显示 {projectName}{" "}
                的真实业务数据。详情只显示装卸中文地址，不显示经纬度；金额、柴油扣款、状态和结算均以服务端快照为准。
              </CardDescription>
              <p className="mt-1 text-xs text-muted-foreground">{TRANSPORT_BUSINESS_DAY_NOTICE}</p>
            </div>
            <CurrentFilterPrintActions
              disabled={!printableTrips.length}
              printLabel="打印当前筛选明细与汇总"
              exportLabel="导出当前筛选 CSV"
              onPrint={() => setFreightPrintOpen(true)}
              onExport={() =>
                onExport(
                  [
                    "运单号",
                    "车辆",
                    "司机",
                    "发票类型",
                    "装土点",
                    "装土中文地址",
                    "卸土点",
                    "卸土中文地址",
                    "开始时间",
                    "装土确认",
                    "闭环 / 卸土确认",
                    "路线",
                    "里程（公里）",
                    "方量（方）",
                    "单价",
                    "总运费",
                    "柴油扣款",
                    "净结算",
                    "状态",
                    "异常",
                    "统计范围（北京时间）",
                  ],
                  printableTrips.map(item => [
                    item.tripNo,
                    item.vehiclePlateNo,
                    item.vehicle?.driverName ?? "",
                    invoiceTypeLabel(item),
                    item.loadLocation?.name,
                    item.loadLocation?.address,
                    item.unloadLocation?.name,
                    item.unloadLocation?.address,
                    dateTime(item.startAt),
                    dateTime(item.loadConfirmedAt),
                    isNfcSingleScanClosed(item)
                      ? `单次刷卡闭环 ${dateTime(item.unloadConfirmedAt)}`
                      : isNfcUnloadOnlyClosed(item)
                        ? `卸土补刷卡闭环 ${dateTime(item.unloadConfirmedAt)}`
                        : dateTime(item.unloadConfirmedAt),
                    item.routeSnapshot?.routePresetId
                      ? `路线 #${item.routeSnapshot.routePresetId}`
                      : "未关联预设",
                    formatQuantity(item.actualDistanceKm),
                    formatQuantity(item.volumeCubicMeters),
                    formatAmount(item.calculatedUnitPrice),
                    formatAmount(item.calculatedAmount),
                    formatAmount(item.fuelDeductionAmount),
                    formatAmount(transportNetAmount(item)),
                    getBusinessStatusLabel(item.status),
                    item.anomalies
                      ?.map(
                        (anomaly: { label?: string }) =>
                          anomaly.label ?? "未命名异常"
                      )
                      .join("；") ?? "",
                    periodDescription,
                  ])
                )
              }
            />
            <Button
              size="sm"
              variant="outline"
              className="h-10 border-[#cbd7d5] bg-white text-[#284651] hover:bg-[#eff6f4]"
              disabled={!printableTrips.length}
              onClick={printTransportSummary}
            >
              <Printer className="mr-1.5 h-4 w-4" />打印汇总
            </Button>
          </div>
          {reviewMode ? (
            <div
              className="flex flex-wrap gap-2"
              role="group"
              aria-label="核验待办视图"
            >
              {(
                [
                  ["pending", "待核验"],
                  ["exceptions", "核验异常"],
                  ["all", "全部运单"],
                ] as const
              ).map(([view, label]) => (
                <Button
                  key={view}
                  variant={reviewView === view ? "default" : "outline"}
                  size="sm"
                  onClick={() => onReviewViewChange?.(view)}
                >
                  {label}
                </Button>
              ))}
            </div>
          ) : null}
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
            <div>
              <Label>汇总期间</Label>
              <Select
                value={filter.periodMode}
                onValueChange={value => update({ periodMode: value })}
              >
                <SelectTrigger className="mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="day">单日</SelectItem>
                  <SelectItem value="month">自然月</SelectItem>
                  <SelectItem value="custom">日期区间</SelectItem>
                  <SelectItem value="all">全部历史</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {filter.periodMode === "day" ? (
              <div>
                <Label>运输日期</Label>
                <Input
                  className="mt-1"
                  type="date"
                  value={filter.date}
                  onChange={event => update({ date: event.target.value })}
                />
              </div>
            ) : null}
            {filter.periodMode === "month" ? (
              <div>
                <Label>运输月份</Label>
                <Input
                  className="mt-1"
                  type="month"
                  value={filter.month}
                  onChange={event => update({ month: event.target.value })}
                />
              </div>
            ) : null}
            {filter.periodMode === "custom" ? (
              <>
                <div>
                  <Label>开始日期</Label>
                  <Input
                    className="mt-1"
                    type="date"
                    value={filter.dateFrom}
                    onChange={event => update({ dateFrom: event.target.value })}
                  />
                </div>
                <div>
                  <Label>结束日期</Label>
                  <Input
                    className="mt-1"
                    type="date"
                    value={filter.dateTo}
                    onChange={event => update({ dateTo: event.target.value })}
                  />
                </div>
              </>
            ) : null}
            <div>
              <Label>车辆</Label>
              <Select
                value={filter.vehicleId}
                onValueChange={value => update({ vehicleId: value })}
              >
                <SelectTrigger className="mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部车辆</SelectItem>
                  {vehicles.map(vehicle => (
                    <SelectItem key={vehicle.id} value={String(vehicle.id)}>
                      {vehicle.plateNo}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>运输路线</Label>
              <Select
                value={filter.routePresetId}
                onValueChange={value => update({ routePresetId: value })}
              >
                <SelectTrigger className="mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部路线</SelectItem>
                  {routePresets.map(route => (
                    <SelectItem key={route.id} value={String(route.id)}>
                      路线 #{route.id}
                      {route.isDefault ? " · 默认" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>核验/结算状态</Label>
              <Select
                value={filter.status}
                onValueChange={value => update({ status: value })}
              >
                <SelectTrigger className="mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部状态（不含作废）</SelectItem>
                  <SelectItem value="draft">草稿</SelectItem>
                  <SelectItem value="submitted">待核验</SelectItem>
                  <SelectItem value="verified">已核验待结算</SelectItem>
                  <SelectItem value="settled">已结算</SelectItem>
                  <SelectItem value="void">已作废</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-3">
            <div className="text-sm text-emerald-900">
              <p className="font-semibold">按选中车辆一键核验</p>
              <p className="mt-1 text-xs leading-5 text-emerald-800">
                仅处理当前日期、路线和状态筛选范围内的待核验运单；每单仍会重新校验现场影像、GPS、闭环资格、权限和结算关联。
              </p>
              {filter.vehicleId === "all" ? (
                <p className="mt-1 text-xs font-semibold text-amber-700">
                  请先在上方“车辆”中选择一台车辆，未选择车辆时不能一键核验。
                </p>
              ) : null}
            </div>
            <Button
              className="bg-emerald-700 hover:bg-emerald-800"
              disabled={
                !active ||
                transitionPending ||
                filter.vehicleId === "all" ||
                !batchVerifyCandidates.length
              }
              title={
                filter.vehicleId === "all"
                  ? "请先选择车辆"
                  : `当前筛选下可核验 ${batchVerifyCandidates.length} 单`
              }
              onClick={() => {
                if (filter.vehicleId === "all") {
                  window.alert("请先选择车辆，再进行一键核验");
                  return;
                }
                if (!batchVerifyCandidates.length) return;
                if (
                  window.confirm(
                    `确认核验车辆 ${selectedVehicleLabel} 当前筛选下的 ${batchVerifyCandidates.length} 单待核验运单？\n\n系统会逐单执行现场影像、GPS、闭环资格、权限和结算关联校验；不符合条件的运单会单独列出，不会被强制放行。`
                  )
                )
                  onBatchVerify();
              }}
            >
              一键核验（{batchVerifyCandidates.length} 单）
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
            <Stat
              label="当前筛选"
              value={periodDescription}
              icon={<MapPinned className="h-4 w-4" />}
            />
            <Stat
              label={filter.status === "void" ? "作废趟次（追溯）" : "有效趟次"}
              value={overview.tripCount}
              icon={<ReceiptText className="h-4 w-4" />}
            />
            <Stat
              label="结算方量"
              value={`${decimal(overview.volume)} 方`}
              icon={<Truck className="h-4 w-4" />}
            />
            <Stat
              label="运费快照基数"
              value={`¥${money(overview.gross)}`}
              icon={<BarChart3 className="h-4 w-4" />}
            />
            <Stat
              label="柴油扣款"
              value={`¥${money(overview.fuel)}`}
              icon={<BarChart3 className="h-4 w-4" />}
            />
            <Stat
              label="净应付测算 / 待办"
              value={`¥${money(overview.net)} / ${overview.pending} 单`}
              icon={<BarChart3 className="h-4 w-4" />}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#d8e3e0] bg-[#f8fcfb] px-3 py-2 text-xs text-slate-600">
            <span className="font-semibold text-[#203c48]">发票类型：</span>
            <Badge className="bg-[#ecf5ff] text-[#1d5f91] hover:bg-[#ecf5ff]">
              刷卡发票
            </Badge>
            <span>车辆 NFC 卡开票</span>
            <Badge className="ml-2 bg-[#edf8ef] text-[#2e7040] hover:bg-[#edf8ef]">
              拍照发票
            </Badge>
            <span>车牌直拍开票；每单类型显示于运单号下方。</span>
          </div>
          <div className="overflow-x-auto rounded-xl border border-[#e1e8e4]">
            <Table className="transport-trip-table min-w-[1180px] text-xs">
              <TableHeader className="bg-[#edf1ed]">
                <TableRow>
                  <TableHead>运单号 / 开票</TableHead>
                  <TableHead>车辆 / 司机</TableHead>
                  <TableHead>发票类型</TableHead>
                  <TableHead>装土 → 卸土</TableHead>
                  <TableHead>装卸时间</TableHead>
                  <TableHead>里程 / 方量</TableHead>
                  <TableHead>费用 / 扣款 / 净额</TableHead>
                  <TableHead>运输进度 / 核验结算</TableHead>
                  <TableHead className="text-right">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell
                      colSpan={9}
                      className="py-10 text-center text-slate-500"
                    >
                      正在读取运输台账…
                    </TableCell>
                  </TableRow>
                ) : trips.length ? (
                  pagination.pageRows.map(item => (
                    <TableRow key={item.id} className="hover:bg-[#fbfaf1]">
                      <TableCell>
                        <p className="font-semibold text-[#203c48]">
                          {item.tripNo}
                        </p>
                      </TableCell>
                      <TableCell>
                        <p className="font-medium">{item.vehiclePlateNo}</p>
                        <p className="mt-1 text-slate-500">
                          {item.vehicle?.driverName || "司机未登记"} ·{" "}
                          {ownershipLabel[item.vehicle?.ownership] ?? "—"}
                        </p>
                      </TableCell>
                      <TableCell>
                        <Badge className={invoiceTypeTone(item)}>
                          {invoiceTypeLabel(item)}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <p className="font-medium">
                          {item.loadLocation?.name || "未设置"} →{" "}
                          {item.unloadLocation?.name || "未设置"}
                        </p>
                        <p className="mt-1 max-w-[220px] truncate text-slate-500">
                          {item.loadLocation?.address || "未登记中文地址"} →{" "}
                          {item.unloadLocation?.address || "未登记中文地址"}
                        </p>
                      </TableCell>
                      <TableCell>
                        <p>开票 {dateTime(item.startAt)}</p>
                        <p className="mt-1 text-slate-500">
                          装 {dateTime(item.loadConfirmedAt)} ·{" "}
                          {isNfcSingleScanClosed(item)
                            ? `单次闭环 ${dateTime(item.unloadConfirmedAt)}`
                            : isNfcUnloadOnlyClosed(item)
                              ? `补刷卡闭环 ${dateTime(item.unloadConfirmedAt)}`
                              : `卸 ${dateTime(item.unloadConfirmedAt)}`}
                        </p>
                      </TableCell>
                      <TableCell>
                        <p>{decimal(item.actualDistanceKm)} 公里</p>
                        <p className="mt-1 text-slate-500">
                          {decimal(item.volumeCubicMeters)} 方
                        </p>
                      </TableCell>
                      <TableCell>
                        <p>总 ¥{money(item.calculatedAmount)}</p>
                        <p className="mt-1 text-slate-500">
                          扣油 ¥{money(item.fuelDeductionAmount)} · 净 ¥
                          {money(transportNetAmount(item))}
                        </p>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          <Badge
                            className={
                              item.status === "void"
                                ? "bg-slate-100 text-slate-600 hover:bg-slate-100"
                                : isNfcSingleScanClosed(item)
                                  ? "bg-indigo-50 text-indigo-700 hover:bg-indigo-50"
                                  : isNfcUnloadOnlyClosed(item)
                                    ? "bg-amber-50 text-amber-700 hover:bg-amber-50"
                                    : item.unloadConfirmedAt
                                      ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-50"
                                      : "bg-sky-50 text-sky-700 hover:bg-sky-50"
                            }
                          >
                            {progressLabel(item)}
                          </Badge>
                          <Badge variant="outline">
                            {getBusinessStatusLabel(item.status)}
                          </Badge>
                          {item.anomalies
                            ?.slice(0, 2)
                            .map((anomaly: { code: string; label: string }) => (
                              <Badge
                                key={anomaly.code}
                                className="bg-amber-50 text-amber-700 hover:bg-amber-50"
                              >
                                {anomaly.label}
                              </Badge>
                            ))}
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => selectTrip(item)}
                          >
                            详情
                          </Button>
                          {canTransition(item, "submitted") ? (
                            <Button
                              size="sm"
                              onClick={() => onTransition(item.id, "submitted")}
                              disabled={transitionPending}
                            >
                              提交
                            </Button>
                          ) : null}
                          {canTransition(item, "verified") ? (
                            <Button
                              size="sm"
                              onClick={() => selectTrip(item)}
                              disabled={transitionPending}
                            >
                              核验
                            </Button>
                          ) : null}
                          {canTransition(item, "settled") ? (
                            <Button
                              size="sm"
                              onClick={() => onTransition(item.id, "settled")}
                              disabled={transitionPending}
                            >
                              结算
                            </Button>
                          ) : null}
                          {canCreateSettlement &&
                          onCreateSettlement &&
                          !item.settlementId &&
                          (item.canCreateSettlement ||
                            item.legacyUnlinkedSettled) ? (
                            <Button
                              size="sm"
                              onClick={() => onCreateSettlement(item)}
                            >
                              {item.legacyUnlinkedSettled
                                ? "核对历史结算"
                                : "生成结算"}
                            </Button>
                          ) : null}
                          {canTransition(item, "void") ? (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                if (
                                  window.confirm(
                                    `确认作废运单 ${item.tripNo}？作废后仅在明确选择已作废时列出，不计入正常运费。`
                                  )
                                )
                                  onTransition(item.id, "void");
                              }}
                              disabled={transitionPending}
                            >
                              作废
                            </Button>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                ) : (
                  <TableRow>
                    <TableCell
                      colSpan={9}
                      className="py-10 text-center text-slate-500"
                    >
                      当前筛选下没有真实运输趟次。
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
          <FinancePagination
            label="运输运单"
            page={pagination.page}
            pageSize={pagination.pageSize}
            total={pagination.total}
            onPageChange={pagination.setPage}
            onPageSizeChange={pagination.setPageSize}
          />
          <p className="text-xs text-slate-500">
            {filter.status === "void"
              ? "作废查询：以下金额仅作追溯，不计入有效成本或应付。"
              : "金额为运单运费快照与净应付测算，不代表实际付款；分页只影响屏幕，打印与导出覆盖当前授权筛选全部运单。"}
          </p>
          <div className="rounded-xl border border-[#d8e3e0] bg-[#f8fcfb] p-3">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <p className="text-sm font-semibold text-[#203c48]">
                  按车辆汇总
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  随当前日、月、全部历史或日期区间筛选同步汇总；按趟结算车辆只计算运费与柴油扣款，不计租金。
                </p>
              </div>
              <Badge variant="outline">{vehicleSummaries.length} 台车辆</Badge>
            </div>
            <div className="overflow-x-auto">
              <Table className="min-w-[920px] text-xs">
                <TableHeader>
                  <TableRow>
                    <TableHead>车辆 / 司机</TableHead>
                    <TableHead>趟次</TableHead>
                    <TableHead>方量</TableHead>
                    <TableHead>总运费</TableHead>
                    <TableHead>柴油扣款</TableHead>
                    <TableHead>净结算</TableHead>
                    <TableHead>已结算 / 待处理</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {vehicleSummaries.length ? (
                    vehicleSummaries.map(item => (
                      <TableRow key={item.vehicleId}>
                        <TableCell>
                          <p className="font-medium">{item.plateNo}</p>
                          <p className="mt-1 text-slate-500">
                            {item.driverName}
                          </p>
                        </TableCell>
                        <TableCell>{item.tripCount}</TableCell>
                        <TableCell>{decimal(item.volume)} 方</TableCell>
                        <TableCell>¥{money(item.gross)}</TableCell>
                        <TableCell>¥{money(item.fuel)}</TableCell>
                        <TableCell className="font-medium">
                          ¥{money(item.net)}
                        </TableCell>
                        <TableCell>
                          {item.settled} / {item.pending}
                        </TableCell>
                      </TableRow>
                    ))
                  ) : (
                    <TableRow>
                      <TableCell
                        colSpan={7}
                        className="py-6 text-center text-slate-500"
                      >
                        当前筛选下暂无可汇总车辆。
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
        </CardContent>
      </Card>
      <Dialog open={freightPrintOpen} onOpenChange={setFreightPrintOpen}>
        <DialogContent className="max-h-[92vh] max-w-7xl overflow-y-auto">
          <style>{`
      @media print {
        @page { size: A4 landscape; margin: 8mm; }
        body * { visibility: hidden !important; }
        #transport-ledger-freight-print, #transport-ledger-freight-print * { visibility: visible !important; }
        #transport-ledger-freight-print { position: absolute; inset: 0; width: 100%; color: #111 !important; background: #fff !important; }
        .ledger-print-hidden { display: none !important; }
        .ledger-freight-print-table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 9px; }
        .ledger-freight-print-table th, .ledger-freight-print-table td { border: 1px solid #222; padding: 4px; vertical-align: middle; word-break: break-word; }
        .ledger-freight-print-table thead { display: table-header-group; }
        .ledger-freight-print-table tr { break-inside: avoid; }
      }
    `}</style>
          <div className="ledger-print-hidden">
            <DialogHeader>
              <DialogTitle>运输运费明细打印</DialogTitle>
              <DialogDescription>
                已复用当前后台筛选条件。点击“打印 / 保存 PDF”后，会打开独立 A4
                横向打印页；请在系统打印窗口选择“另存为 PDF”。
              </DialogDescription>
            </DialogHeader>
          </div>
          <section
            id="transport-ledger-freight-print"
            className="mt-4 bg-white p-3 text-[#15110e]"
          >
            <header className="border-b-2 border-[#203c48] pb-3 text-center">
              <h1 className="text-xl font-bold">运输运费明细表</h1>
              <p className="mt-1 text-xs">
                项目：{projectName}　|　期间：{periodDescription}　|　车牌：
                {selectedVehicleLabel}
              </p>
              <p className="mt-1 text-xs">
                路线：{selectedRouteLabel}　|　状态：{selectedStatusLabel}
                　|　生成时间：{formatChinaDateTime(new Date())}
              </p>
            </header>
            <table
              className={`ledger-freight-print-table ${PRINT_PREVIEW_TABLE_FIT_CLASS} mt-3 text-[0.625rem]`}
            >
              <colgroup>
                {TRANSPORT_FREIGHT_PRINT_COLUMN_WIDTHS.map((width, index) => (
                  <col key={index} style={{ width: `${width}%` }} />
                ))}
              </colgroup>
              <thead className="bg-[#e8efed]">
                <tr>
                  <th>序号</th>
                  <th>业务时间</th>
                  <th>车牌</th>
                  <th>运单号</th>
                  <th>运输路线</th>
                  <th>方量（方）</th>
                  <th>里程（公里）</th>
                  <th>运价</th>
                  <th>应付运费</th>
                  <th>柴油扣款</th>
                  <th>净额</th>
                  <th>状态</th>
                </tr>
              </thead>
              <tbody>
                {printableTrips.map((item, index) => (
                  <tr key={item.id}>
                    <td className="text-center">{index + 1}</td>
                    <td>{dateTime(item.startAt)}</td>
                    <td>{item.vehiclePlateNo}</td>
                    <td>{item.tripNo}</td>
                    <td>
                      {item.loadLocation?.name || "未设置"} →{" "}
                      {item.unloadLocation?.name || "未设置"}
                    </td>
                    <td className="text-right">
                      {decimal(item.volumeCubicMeters)}
                    </td>
                    <td className="text-right">
                      {decimal(item.actualDistanceKm)} 公里
                    </td>
                    <td className="text-right">
                      ¥{money(item.calculatedUnitPrice)}
                    </td>
                    <td className="text-right">
                      ¥{money(item.calculatedAmount)}
                    </td>
                    <td className="text-right">
                      ¥{money(item.fuelDeductionAmount)}
                    </td>
                    <td className="text-right">
                      ¥{money(transportNetAmount(item))}
                    </td>
                    <td className="text-center">
                      {getBusinessStatusLabel(item.status)}
                    </td>
                  </tr>
                ))}
                <tr className="bg-[#e8efed] font-bold">
                  <td colSpan={5}>
                    合计：运单趟数 {printableTrips.length} 趟，去重车辆数{" "}
                    {printOverview.vehicleIds.size} 辆
                  </td>
                  <td className="text-right">
                    {decimal(printOverview.volume)}
                  </td>
                  <td>—</td>
                  <td>—</td>
                  <td className="text-right">¥{money(printOverview.gross)}</td>
                  <td className="text-right">¥{money(printOverview.fuel)}</td>
                  <td className="text-right">¥{money(printOverview.net)}</td>
                  <td>—</td>
                </tr>
              </tbody>
            </table>
            <footer className="mt-4 grid grid-cols-2 gap-8 text-[0.625rem]">
              <span>制表人：________________</span>
              <span>审核人：________________</span>
            </footer>
          </section>
          <DialogFooter className="ledger-print-hidden">
            <Button
              variant="outline"
              onClick={() => setFreightPrintOpen(false)}
            >
              关闭
            </Button>
            <Button
              className="bg-[#203c48] hover:bg-[#17313b]"
              disabled={!printableTrips.length}
              onClick={printFreightStatement}
            >
              <Printer className="mr-1.5 h-4 w-4" />
              打印 / 保存 PDF
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(selectedTrip)}
        onOpenChange={open => {
          if (!open) setSelectedTrip(null);
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-6xl 2xl:max-w-[1440px]">
          <DialogHeader>
            <DialogTitle>
              {selectedTrip
                ? `完整运单详情 · ${selectedTrip.tripNo}`
                : "完整运单详情"}
            </DialogTitle>
            <DialogDescription>
              展示真实运输、核验和结算快照。地点只显示中文名称与地址，不显示装卸经纬度。
            </DialogDescription>
          </DialogHeader>
          {selectedTrip ? (
            <div className="space-y-4">
              {isNfcSingleScanClosed(selectedTrip) ? (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-sm leading-6 text-indigo-800">
                  本运单按管理员开启的“刷卡发票即完成整车运输闭环”特殊模式完成。该记录没有卸土刷卡事件、卸土定位确认或卸土管理员，当前仅为单次刷卡闭环后的待核验状态。
                </div>
              ) : null}
              {isNfcUnloadOnlyClosed(selectedTrip) ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm leading-6 text-amber-900">
                  本运单按路线开启的“卸土点补刷卡完成闭环”规则完成。记录了卸土点刷卡与路线安全校验，但未记录装土点刷卡，系统不会伪造实际装土时间；请在核验前结合现场资料确认。
                </div>
              ) : null}
              <div className="grid gap-3 rounded-xl bg-slate-50 p-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
                <Detail
                  label="车辆 / 司机"
                  value={`${selectedTrip.vehiclePlateNo} · ${selectedTrip.vehicle?.driverName || "未登记"}`}
                />
                <Detail
                  label="车辆性质 / 理论方量"
                  value={`${ownershipLabel[selectedTrip.vehicle?.ownership] ?? "—"} · ${decimal(selectedTrip.vehicle?.theoreticalVolumeCubicMeters)} 方`}
                />
                <Detail
                  label="状态"
                  value={getBusinessStatusLabel(selectedTrip.status)}
                />
                <Detail
                  label="结算 / 付款（独立状态）"
                  value={transportSettlementLabel(selectedTrip)}
                />
                <Detail
                  label="装土点"
                  value={`${selectedTrip.loadLocation?.name || "未设置"}`}
                />
                <Detail
                  label="卸土点"
                  value={`${selectedTrip.unloadLocation?.name || "未设置"}`}
                />
                <Detail
                  label="装土发票管理员 / 执行时间"
                  value={`${selectedTrip.loadConfirmation?.administratorName || "未确认"} · ${dateTime(selectedTrip.loadConfirmation?.confirmedAt)}`}
                />
                <Detail
                  label={
                    isNfcSingleScanClosed(selectedTrip)
                      ? "单次闭环状态"
                      : isNfcUnloadOnlyClosed(selectedTrip)
                        ? "补刷卡闭环状态"
                        : "卸土确认管理员 / 执行时间"
                  }
                  value={
                    isNfcSingleScanClosed(selectedTrip)
                      ? "未记录实际卸土确认"
                      : isNfcUnloadOnlyClosed(selectedTrip)
                        ? "已记录卸土点刷卡，未记录装土点刷卡"
                        : `${selectedTrip.unloadConfirmation?.administratorName || "未确认"} · ${dateTime(selectedTrip.unloadConfirmation?.confirmedAt)}`
                  }
                />
                <Detail
                  label="装土点中文地址"
                  value={`${selectedTrip.loadLocation?.address || "未登记"}`}
                />
                <Detail
                  label="卸土点中文地址"
                  value={`${selectedTrip.unloadLocation?.address || "未登记"}`}
                />
                <Detail
                  label="运输路线 / 开票方式"
                  value={`${selectedTrip.routeSnapshot?.routePresetId ? `路线 #${selectedTrip.routeSnapshot.routePresetId}` : "未关联预设"} · ${selectedTrip.invoiceMode === "plate_photo" ? "车牌直拍" : "NFC 刷卡"}`}
                />
              </div>
              <div className="grid gap-3 rounded-xl border border-[#d8e3e0] p-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
                <Detail
                  label="开票时间"
                  value={dateTime(selectedTrip.startAt)}
                />
                <Detail
                  label="装土确认时间"
                  value={dateTime(selectedTrip.loadConfirmedAt)}
                />
                <Detail
                  label={
                    isNfcSingleScanClosed(selectedTrip)
                      ? "单次闭环时间（非卸土确认）"
                      : isNfcUnloadOnlyClosed(selectedTrip)
                        ? "卸土补刷卡时间"
                        : "卸土确认时间"
                  }
                  value={dateTime(selectedTrip.unloadConfirmedAt)}
                />
                <Detail label="结束时间" value={dateTime(selectedTrip.endAt)} />
                <Detail
                  label="实际里程"
                  value={`${decimal(selectedTrip.actualDistanceKm)} 公里`}
                />
                <Detail
                  label="运输方量 / 吨位"
                  value={`${decimal(selectedTrip.volumeCubicMeters)} 方 / ${selectedTrip.weightTons === null ? "未登记" : `${decimal(selectedTrip.weightTons)} 吨`}`}
                />
                <Detail
                  label="单价 / 总运费"
                  value={`¥${money(selectedTrip.calculatedUnitPrice)} / ¥${money(selectedTrip.calculatedAmount)}`}
                />
                <Detail
                  label="柴油扣款 / 净结算"
                  value={`¥${money(selectedTrip.fuelDeductionAmount)} / ¥${money(transportNetAmount(selectedTrip))}`}
                />
              </div>
              <div className="rounded-xl border border-[#e1e8e4] p-3">
                <p className="text-sm font-semibold text-[#203c48]">
                  装卸刷卡、核验与异常轨迹
                </p>
                {selectedTrip.cardEvents?.length ? (
                  <div className="mt-2 space-y-2">
                    {selectedTrip.cardEvents.map(
                      (event: any, index: number) => (
                        <div
                          key={`${event.eventType}-${index}`}
                          className="rounded-lg bg-slate-50 p-2 text-xs"
                        >
                          <p className="font-medium">
                            {event.eventType === "load" ? "装土" : "卸土"}刷卡 ·{" "}
                            {dateTime(event.occurredAt)} ·{" "}
                            {getCardValidationStatusLabel(
                              event.validationStatus
                            )}
                          </p>
                          <p className="mt-1 text-slate-500">
                            {cardEventSummary(event)}
                          </p>
                        </div>
                      )
                    )}
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-slate-500">
                    暂无读卡事件；当前仍以运单状态和服务端核验为准。
                  </p>
                )}
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <div>
                    <p className="text-xs font-semibold">装土 / 发票照片</p>
                    {selectedTrip.loadInvoiceEvidence ? (
                      <ProtectedImagePreview
                        file={selectedTrip.loadInvoiceEvidence}
                        title="装土 / 发票现场照片"
                        className="mt-2 rounded border px-3 py-2 text-sky-700"
                      />
                    ) : (
                      <p className="mt-1 text-xs text-slate-500">
                        未关联装土照片；有效刷卡记录不伪造影像。
                      </p>
                    )}
                  </div>
                  <div>
                    <p className="text-xs font-semibold">卸土现场照片</p>
                    {selectedTrip.unloadSiteEvidence ? (
                      <ProtectedImagePreview
                        file={selectedTrip.unloadSiteEvidence}
                        title="卸土现场照片"
                        className="mt-2 rounded border px-3 py-2 text-sky-700"
                      />
                    ) : (
                      <p className="mt-1 text-xs text-slate-500">
                        未关联卸土照片；特殊单次闭环不代表实际卸土。
                      </p>
                    )}
                  </div>
                </div>
                <p className="mt-3 text-xs text-slate-600">
                  异常：
                  {selectedTrip.anomalies?.length
                    ? selectedTrip.anomalies
                        .map(
                          (anomaly: { label?: string }) =>
                            anomaly.label ?? "未命名异常"
                        )
                        .join("；")
                    : "无"}
                </p>
              </div>
              {canTransition(selectedTrip, "verified") ? (
                <section className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                  <p className="text-sm font-semibold">核验放行依据</p>
                  <p className="mt-1 text-xs leading-5">
                    {selectedTrip.reviewEligibility?.eligible
                      ? "服务端确认具备闭环资格；请核对现场资料。"
                      : selectedTrip.reviewEligibility?.reasons?.join("；") ||
                        "资格由服务端校验，未完成闭环不能放行。"}
                  </p>
                  <div className="mt-3 flex items-start gap-2">
                    <Checkbox
                      id="transport-trip-review-confirmed"
                      className="mt-0.5"
                      checked={reviewConfirmed}
                      disabled={transitionPending || !active}
                      onCheckedChange={checked =>
                        setReviewConfirmed(checked === true)
                      }
                    />
                    <Label
                      htmlFor="transport-trip-review-confirmed"
                      className="cursor-pointer text-sm leading-5"
                    >
                      我已核对现场装卸资料及异常 /
                      特殊闭环情况，确认本运单可以核验放行。
                    </Label>
                  </div>
                  <p className="mt-2 text-xs text-slate-600">
                    勾选后可直接确认，无需填写意见；系统仍校验真实闭环，不补造装卸时间，也不代表已结算或已付款。
                  </p>
                  <Button
                    className="mt-3"
                    disabled={
                      transitionPending ||
                      !active ||
                      selectedTrip.reviewEligibility?.eligible === false ||
                      !reviewConfirmed
                    }
                    onClick={() => {
                      if (
                        !reviewConfirmed ||
                        transitionPending ||
                        !active ||
                        selectedTrip.reviewEligibility?.eligible === false
                      )
                        return;
                      onTransition(
                        selectedTrip.id,
                        "verified",
                        undefined,
                        true
                      );
                    }}
                  >
                    确认核验放行
                  </Button>
                </section>
              ) : null}
            </div>
          ) : null}
          <DialogFooter>
            <Button onClick={() => setSelectedTrip(null)}>关闭</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Stat({
  label,
  value,
  icon,
}: {
  label: string;
  value: string | number;
  icon: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-[#e1e8e4] bg-white p-3">
      <div className="flex items-center justify-between text-xs text-slate-500">
        <span>{label}</span>
        {icon}
      </div>
      <p className="mt-2 text-base font-semibold text-[#203c48]">{value}</p>
    </div>
  );
}
function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-slate-500">{label}</p>
      <p className="mt-1 break-words font-medium text-slate-800">{value}</p>
    </div>
  );
}
