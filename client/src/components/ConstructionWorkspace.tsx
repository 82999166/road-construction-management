import { StoredDocumentNumber } from "./StoredDocumentNumber";
import { ConstructionReportSheet } from "./ConstructionReportSheet";
import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { BusinessWorkspaceNavigation } from "@/components/BusinessWorkspaceNavigation";
import {
  FinancePagination,
  useFinancePagination,
} from "@/components/FinanceWorkspaceNavigation";
import BusinessStatusBadge, {
  getBusinessStatusLabel,
} from "@/components/BusinessStatusBadge";
import { ProtectedImagePreview } from "@/components/ProtectedImagePreview";
import {
  formatChinaDate,
  formatChinaDateTime,
  toChinaDateInput,
} from "@/lib/businessTime";
import { openA4PrintDocument } from "@/lib/a4Print";
import {
  assertConstructionOutputManifest,
  assertConstructionOutputSnapshot,
  constructionOutputBatchRows,
  constructionCsv,
  constructionPrintBody,
  constructionPrintEvidencePhotos,
  downloadConstructionCsv,
  CONSTRUCTION_WEATHER,
  type ConstructionWorkspaceReport,
} from "@/lib/constructionOutput";
import {
  constructionFilterInput,
  constructionReviewDrillFilter,
  constructionRowActions,
  CONSTRUCTION_WORKSPACE_TABS,
  type ConstructionStatus,
  type ConstructionWorkspaceFilter,
  type ConstructionWorkspaceTab,
} from "@shared/constructionWorkspace";
import { getUserFacingErrorMessage } from "@/lib/userFacingError";
import {
  CalendarDays,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CircleHelp,
  Download,
  FileText,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import { toast } from "sonner";
import { ConstructionIssuePriorityBadge } from "./ConstructionIssuePriorityBadge";

export type { ConstructionWorkspaceReport } from "@/lib/constructionOutput";
const COLUMN_SCOPE = {
  ledger: "全部符合条件日报（含草稿、问题及安全记录）",
  review: "仅已提交、待审核日报",
  issues: "原日报问题记录子视图（兼容历史安全资料）",
  archive: "仅已归档日报",
} as const;
function pcExcerpt(value: string | null | undefined, limit = 120) {
  const content = value?.trim();
  if (!content) return "未填写";
  return content.length > limit ? `${content.slice(0, limit)}…` : content;
}
function initialFilter(
  tab: ConstructionWorkspaceTab
): ConstructionWorkspaceFilter {
  const date = tab === "ledger" || tab === "issues" ? toChinaDateInput() : "";
  return {
    dateFrom: date,
    dateTo: date,
    createdBy: "all",
    keyword: "",
    status: "all",
    issueScope: "all",
    issuePriority: "all",
  };
}
export interface ConstructionWorkspaceProps {
  projectId: number;
  projectName?: string;
  active?: boolean;
  mobile?: boolean;
  onCreate?: () => void;
  onEdit?: (report: ConstructionWorkspaceReport) => void;
  onTransition?: (
    report: ConstructionWorkspaceReport,
    nextStatus: ConstructionStatus
  ) => void;
  transitionPending?: boolean;
  renderMobileActions?: (
    report: ConstructionWorkspaceReport,
    capabilities: { canSupervisorReview: boolean }
  ) => ReactNode;
}
export function ConstructionReportDetail({
  report,
  active = true,
  projectName,
}: {
  report: ConstructionWorkspaceReport;
  active?: boolean;
  projectName?: string;
}) {
  const evidenceInput = useMemo(
    () => ({ projectId: report.projectId, reportIds: [report.id] }),
    [report.projectId, report.id]
  );
  const evidence = trpc.construction.reportEvidence.useQuery(evidenceInput, {
    enabled: active && report.projectId > 0 && report.id > 0,
    retry: false,
    staleTime: 0,
  });
  return (
    <div className="min-w-0 space-y-4 [overflow-wrap:anywhere]">
      <div className="rounded-lg border bg-white p-3 sm:p-5">
        <ConstructionReportSheet
          report={report}
          projectName={projectName || `项目 #${report.projectId}`}
        />
      </div>
      <section>
        <h3 className="font-semibold">关联现场照片</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          详情打开时申请短时签名影像供站内预览；打印会重新核验并包含全部关联照片；CSV仅文字。
        </p>
        {evidence.isError ? (
          <div className="mt-2 rounded border p-3 text-sm" role="alert">
            关联照片读取失败，不能视为无照片。
            <Button
              size="sm"
              variant="outline"
              onClick={() => void evidence.refetch()}
            >
              重试照片
            </Button>
          </div>
        ) : evidence.isFetching ? (
          <p className="mt-2 text-sm">正在读取关联现场照片…</p>
        ) : !evidence.data?.length ? (
          <p className="mt-2 text-sm text-muted-foreground">
            该日报暂未关联照片。
          </p>
        ) : (
          <div className="mt-3 grid grid-cols-2 gap-3">
            {evidence.data.map((photo, index) => (
              <ProtectedImagePreview
                key={photo.id}
                file={{ url: photo.url, fileName: photo.fileName }}
                title={`施工日报照片 ${index + 1}`}
                description="现场照片仅在授权项目范围内站内预览。"
                className="block w-full min-w-0 rounded-lg border p-2"
              >
                <img
                  src={photo.url}
                  alt={photo.description || `施工日报照片 ${index + 1}`}
                  className="aspect-[4/3] w-full rounded bg-slate-100 object-contain"
                />
                <p className="mt-1 whitespace-pre-wrap text-xs leading-5">
                  {photo.description} · {formatChinaDateTime(photo.capturedAt)}{" "}
                  · 点击预览
                </p>
              </ProtectedImagePreview>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export default function ConstructionWorkspace({
  projectId,
  projectName = "当前项目",
  active = true,
  mobile = false,
  onCreate,
  onEdit,
  onTransition,
  transitionPending = false,
  renderMobileActions,
}: ConstructionWorkspaceProps) {
  const utils = trpc.useUtils();
  const [tab, setTab] = useState<ConstructionWorkspaceTab>("ledger");
  const [filters, setFilters] = useState<
    Record<ConstructionWorkspaceTab, ConstructionWorkspaceFilter>
  >(() => ({
    ledger: initialFilter("ledger"),
    review: initialFilter("review"),
    issues: initialFilter("issues"),
    archive: initialFilter("archive"),
  }));
  const [detail, setDetail] = useState<ConstructionWorkspaceReport | null>(
    null
  );
  const [helpOpen, setHelpOpen] = useState(false);
  const [outputBusy, setOutputBusy] = useState(false);
  const [outputPlan, setOutputPlan] = useState<{
    action: "print" | "export";
    total: number;
    contextRevision: number;
    input: ReturnType<typeof constructionFilterInput>;
    filterText: string;
    projectName: string;
    batches: Array<{ batch: number; ids: number[]; from: number; to: number }>;
    completed: number[];
  } | null>(null);
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const filter = filters[tab];
  const input = useMemo(
    () => constructionFilterInput(projectId, tab, filter),
    [projectId, tab, filter]
  );
  const outputContext = useRef({ key: "", revision: 0 });
  const outputLock = useRef(false);
  const outputBatchLock = useRef(false);
  const enabled =
    active &&
    Number.isInteger(projectId) &&
    projectId > 0 &&
    !(filter.dateFrom && filter.dateTo && filter.dateFrom > filter.dateTo);
  const reports = trpc.construction.listReports.useQuery(input, {
    enabled,
    retry: false,
    placeholderData: undefined,
  });
  const summary = trpc.construction.summary.useQuery(input, {
    enabled,
    retry: false,
    placeholderData: undefined,
  });
  const submitterInput = useMemo(() => ({ projectId }), [projectId]);
  const submitters = trpc.construction.reportSubmitterOptions.useQuery(
    submitterInput,
    {
      enabled: active && Number.isInteger(projectId) && projectId > 0,
      retry: false,
      placeholderData: undefined,
    }
  );
  const capabilityInput = useMemo(
    () => ({
      projectId,
      surface: mobile ? ("mobile" as const) : ("pc" as const),
    }),
    [projectId, mobile]
  );
  const capabilities = trpc.construction.capabilities.useQuery(
    capabilityInput,
    {
      enabled: active && Number.isInteger(projectId) && projectId > 0,
      retry: false,
      placeholderData: undefined,
    }
  );
  const capabilityReady =
    active &&
    Number.isInteger(projectId) &&
    projectId > 0 &&
    !capabilities.isLoading &&
    !capabilities.isFetching &&
    !capabilities.isError &&
    !capabilities.isPlaceholderData &&
    Boolean(capabilities.data);
  const caps = capabilityReady ? capabilities.data : undefined;
  // 项目切换时拒绝上一项目的占位/缓存行；未知、加载和错误均不冒充真实零条。
  const wrongProjectRows = Boolean(
    reports.data?.some(row => row.projectId !== projectId)
  );
  const listReady =
    enabled &&
    capabilityReady &&
    !wrongProjectRows &&
    !reports.isLoading &&
    !reports.isFetching &&
    !reports.isError &&
    !reports.isPlaceholderData &&
    reports.data !== undefined;
  const summaryReady =
    enabled &&
    capabilityReady &&
    !wrongProjectRows &&
    !summary.isLoading &&
    !summary.isFetching &&
    !summary.isError &&
    !summary.isPlaceholderData &&
    summary.data !== undefined;
  const statistics = summaryReady ? summary.data : undefined;
  const detailContext = useRef({ key: "", revision: 0 });
  const detailContextKey = JSON.stringify([
    active,
    projectId,
    detail?.id,
    caps?.canPrint,
  ]);
  if (detailContext.current.key !== detailContextKey)
    detailContext.current = {
      key: detailContextKey,
      revision: detailContext.current.revision + 1,
    };
  useEffect(
    () => () => {
      detailContext.current.revision += 1;
      outputContext.current.revision += 1;
    },
    []
  );
  const outputContextKey = JSON.stringify([
    active,
    projectName,
    input,
    caps?.canPrint,
    caps?.canExport,
  ]);
  // 渲染即取消旧上下文；单调版本使A→B→A也不能恢复迟到请求。
  if (outputContext.current.key !== outputContextKey)
    outputContext.current = {
      key: outputContextKey,
      revision: outputContext.current.revision + 1,
    };
  useEffect(() => {
    setOutputPlan(null);
  }, [outputContextKey]);
  const rows = useMemo(
    () =>
      listReady
        ? [...(reports.data ?? [])].sort((a, b) =>
            formatChinaDate(b.reportDate).localeCompare(
              formatChinaDate(a.reportDate)
            )
          )
        : [],
    [listReady, reports.data]
  );
  const pagination = useFinancePagination(rows, JSON.stringify(input));
  useEffect(() => {
    setDetail(null);
    setOutputPlan(null);
    setMobileFilterOpen(false);
    setFilters({
      ledger: initialFilter("ledger"),
      review: initialFilter("review"),
      issues: initialFilter("issues"),
      archive: initialFilter("archive"),
    });
  }, [projectId]);
  useEffect(() => {
    if (!active) {
      setDetail(null);
      setOutputPlan(null);
    }
  }, [active]);
  useEffect(() => {
    setDetail(null);
    setOutputPlan(null);
  }, [input]);
  const patchFilter = (patch: Partial<ConstructionWorkspaceFilter>) =>
    setFilters(current => ({
      ...current,
      [tab]: { ...current[tab], ...patch },
    }));
  const clearDates = () => patchFilter({ dateFrom: "", dateTo: "" });
  function returnToLedger() {
    setFilters(current => ({
      ...current,
      ledger: { ...current.issues, issueScope: "all", issuePriority: "all" },
    }));
    setTab("ledger");
  }
  const columnLabel = CONSTRUCTION_WORKSPACE_TABS.find(
    item => item.value === tab
  )?.label;
  const todayInput = toChinaDateInput();
  const isTodayRange =
    filter.dateFrom === todayInput && filter.dateTo === todayInput;
  const isAllDates = !filter.dateFrom && !filter.dateTo;
  const mobileDateLabel = isAllDates
    ? "不限日期"
    : isTodayRange
      ? `今天（${formatChinaDate(todayInput)}）`
      : filter.dateFrom === filter.dateTo
        ? formatChinaDate(filter.dateFrom)
        : `${filter.dateFrom ? formatChinaDate(filter.dateFrom) : "不限开始"} 至 ${filter.dateTo ? formatChinaDate(filter.dateTo) : "不限结束"}`;
  const activeMobileExtraCount =
    (filter.createdBy !== "all" ? 1 : 0) +
    (filter.status !== "all" ? 1 : 0) +
    (filter.keyword.trim() ? 1 : 0) +
    (filter.issueScope !== "all" ? 1 : 0) +
    ((filter.issuePriority ?? "all") !== "all" ? 1 : 0) +
    (!isTodayRange && !isAllDates ? 1 : 0);
  const selectedSubmitterName =
    filter.createdBy !== "all"
      ? (submitters.data?.find(item => String(item.id) === filter.createdBy)
          ?.name ?? "指定管理员")
      : null;
  const dateRangeText =
    !filter.dateFrom && !filter.dateTo
      ? "不限日期"
      : filter.dateFrom === filter.dateTo
        ? `${filter.dateFrom}（北京时间）`
        : `${filter.dateFrom || "不限开始"} 至 ${filter.dateTo || "不限结束"}（北京时间）`;
  const refresh = () =>
    void Promise.all([
      reports.refetch(),
      summary.refetch(),
      submitters.refetch(),
      capabilities.refetch(),
    ]);
  const filterText = `${CONSTRUCTION_WORKSPACE_TABS.find(item => item.value === tab)?.label}；日期 ${filter.dateFrom || "不限"} 至 ${filter.dateTo || "不限"}；提交管理员 ${submitters.data?.find(item => String(item.id) === filter.createdBy)?.name || "全部"}；状态 ${filter.status === "all" ? "全部（按栏目范围）" : getBusinessStatusLabel(filter.status)}；问题范围 ${{ all: "全部（按栏目范围）", recorded: "仅有问题/历史记录", quality: "问题记录", safety: "历史安全资料", unreplied: "未回复", replied: "已有回复" }[filter.issueScope]}；问题等级 ${{ all: "全部", urgent: "紧急", normal: "一般", unclassified: "未分级" }[filter.issuePriority ?? "all"]}；关键词 ${filter.keyword.trim() || "全部"}`;
  function drillReview() {
    if (!summaryReady || !statistics?.submitted) return;
    setFilters(current => ({
      ...current,
      review: constructionReviewDrillFilter(tab, filter),
    }));
    setTab("review");
  }
  async function outputBatch(
    plan: NonNullable<typeof outputPlan>,
    batch: NonNullable<typeof outputPlan>["batches"][number]
  ) {
    if (
      outputBatchLock.current ||
      !enabled ||
      !(plan.action === "print" ? caps?.canPrint : caps?.canExport) ||
      plan.contextRevision !== outputContext.current.revision
    )
      return;
    outputBatchLock.current = true;
    const contextRevision = plan.contextRevision;
    const isCurrent = () =>
      enabled && active && outputContext.current.revision === contextRevision;
    setOutputBusy(true);
    try {
      const currentManifest = await utils.construction.outputManifest.fetch({
        ...plan.input,
        action: plan.action,
      });
      if (outputContext.current.revision !== contextRevision) {
        toast.info("项目、栏目、筛选或权限已变化，本批输出已取消，请重新生成");
        return;
      }
      assertConstructionOutputSnapshot(plan, currentManifest);
      const request = { ...plan.input, reportIds: batch.ids };
      const fetchedRows =
        plan.action === "print"
          ? await utils.construction.printReports.fetch(request)
          : await utils.construction.exportReports.fetch(request);
      if (outputContext.current.revision !== contextRevision) {
        toast.info(
          "项目、栏目、筛选或权限已变化，本次迟到输出已取消，请在当前范围重新生成"
        );
        return;
      }
      const outputRows = constructionOutputBatchRows(
        fetchedRows,
        batch.ids,
        plan.input.projectId
      );
      const metadata = {
        projectName: plan.projectName,
        filterText: plan.filterText,
        total: plan.total,
        offset: batch.from - 1,
        batchLabel: `第${batch.batch}/${plan.batches.length}批（${batch.from}–${batch.to}）`,
      };
      if (plan.action === "print") {
        const evidence = await utils.construction.printEvidence.fetch(request);
        if (!isCurrent()) {
          toast.info(
            "项目、栏目、筛选或权限已变化，本批照片打印已取消，请重新生成"
          );
          return;
        }
        const photos = constructionPrintEvidencePhotos(evidence, outputRows);
        await openA4PrintDocument({
          title: "施工日志批量打印",
          orientation: "portrait",
          marginMm: 12,
          waitForImages: true,
          isCurrent,
          bodyHtml: constructionPrintBody(outputRows, metadata, photos),
        });
        if (!isCurrent()) {
          toast.info(
            "项目、栏目、筛选或权限已变化，本批打印已取消，请重新生成"
          );
          return;
        }
      } else
        downloadConstructionCsv(
          `施工日报-${plan.input.dateFrom || "不限日期"}-第${batch.batch}批.csv`,
          constructionCsv(outputRows, metadata)
        );
      setOutputPlan(current =>
        current === plan
          ? {
              ...current,
              completed: Array.from(
                new Set([...current.completed, batch.batch])
              ),
            }
          : current
      );
      toast.success(
        plan.action === "print"
          ? `第${batch.batch}批已送交打印，请核对打印对话框是否完成`
          : `第${batch.batch}批已生成下载，共${outputRows.length}份`
      );
    } catch (error) {
      const code =
        (error as { code?: string; data?: { code?: string } } | null)?.data
          ?.code ?? (error as { code?: string } | null)?.code;
      if (code === "CANCELLED") {
        toast.info("项目、栏目、筛选或权限已变化，本批打印已取消，请重新生成");
        return;
      }
      if (code === "CONFLICT" || code === "FORBIDDEN") setOutputPlan(null);
      toast.error(
        getUserFacingErrorMessage(error, "本批输出未生成，请刷新清单后重试")
      );
    } finally {
      outputBatchLock.current = false;
      setOutputBusy(false);
    }
  }
  async function beginOutput(action: "print" | "export") {
    if (
      outputLock.current ||
      outputBatchLock.current ||
      !listReady ||
      outputContext.current.key !== outputContextKey ||
      !(action === "print" ? caps?.canPrint : caps?.canExport)
    )
      return;
    outputLock.current = true;
    const contextRevision = outputContext.current.revision;
    setOutputPlan(null);
    setOutputBusy(true);
    try {
      const manifest = await utils.construction.outputManifest.fetch({
        ...input,
        action,
      });
      if (outputContext.current.revision !== contextRevision) {
        toast.info(
          "项目、栏目、筛选或权限已变化，本次输出清单已取消，请重新生成"
        );
        return;
      }
      assertConstructionOutputManifest(manifest);
      if (!manifest.total) {
        toast.info("当前筛选暂无可输出的日报");
        return;
      }
      const plan = {
        action,
        total: manifest.total,
        contextRevision,
        input: { ...input },
        filterText,
        projectName,
        batches: manifest.batches.map(batch => ({
          ...batch,
          ids: [...batch.ids],
        })),
        completed: [] as number[],
      };
      if (manifest.total > 250) setOutputPlan(plan);
      else await outputBatch(plan, manifest.batches[0]);
    } catch (error) {
      toast.error(
        getUserFacingErrorMessage(
          error,
          "施工输出清单读取失败，请检查授权后重试"
        )
      );
    } finally {
      outputLock.current = false;
      setOutputBusy(false);
    }
  }
  const selectClass =
    "h-11 min-h-10 w-full min-w-0 max-w-full rounded-md border border-input bg-background px-2 pr-8 text-base sm:h-10 sm:text-sm";
  async function printDetail(report: ConstructionWorkspaceReport) {
    const revision = detailContext.current.revision;
    const contextRevision = outputContext.current.revision;
    if (
      detailContext.current.key !== detailContextKey ||
      !enabled ||
      !caps?.canPrint ||
      outputBusy ||
      outputLock.current ||
      outputBatchLock.current ||
      report.projectId !== projectId ||
      detail?.id !== report.id
    )
      return;
    outputBatchLock.current = true;
    setOutputBusy(true);
    const isCurrent = () =>
      enabled &&
      active &&
      detailContext.current.revision === revision &&
      outputContext.current.revision === contextRevision;
    try {
      const request = {
        ...input,
        reportIds: [report.id],
      };
      const latest = await utils.construction.printReports.fetch(request);
      if (!isCurrent()) {
        toast.info(
          "详情、项目、筛选或权限已变化，本份打印已取消，请重新打开详情"
        );
        return;
      }
      const rows = constructionOutputBatchRows(latest, [report.id], projectId);
      const evidence = await utils.construction.printEvidence.fetch(request);
      if (!isCurrent()) {
        toast.info(
          "详情、项目、筛选或权限已变化，本份照片打印已取消，请重新打开详情"
        );
        return;
      }
      const photos = constructionPrintEvidencePhotos(evidence, rows);
      await openA4PrintDocument({
        title: "施工日报",
        orientation: "portrait",
        marginMm: 12,
        waitForImages: true,
        isCurrent,
        bodyHtml: constructionPrintBody(
          rows,
          {
            projectName,
            filterText: "单份详情",
            total: 1,
            batchLabel: "施工日报详情",
          },
          photos
        ),
      });
      if (!isCurrent()) {
        toast.info(
          "详情、项目、筛选或权限已变化，本份打印已取消，请重新打开详情"
        );
        return;
      }
      toast.success("施工日报已送交打印，请在打印对话框选择A4竖版或保存PDF");
    } catch (error) {
      const code =
        (error as { code?: string; data?: { code?: string } } | null)?.data
          ?.code ?? (error as { code?: string } | null)?.code;
      if (code === "CANCELLED") {
        toast.info(
          "详情、项目、筛选或权限已变化，本份打印已取消，请重新打开详情"
        );
        return;
      }
      if (code === "CONFLICT" || code === "FORBIDDEN") setOutputPlan(null);
      toast.error(
        getUserFacingErrorMessage(error, "施工日报打印失败，请刷新后重试")
      );
    } finally {
      outputBatchLock.current = false;
      setOutputBusy(false);
    }
  }
  function actions(report: ConstructionWorkspaceReport) {
    const permission = constructionRowActions(report.status, {
      canEdit: Boolean(caps?.canEdit),
      canTransition: true,
    });
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          className={
            mobile
              ? "h-8 rounded-lg border-[#e3cdb7] bg-white px-3 text-xs text-[#6b4835] hover:bg-[#f7ecde]"
              : undefined
          }
          disabled={!listReady}
          onClick={() => {
            if (listReady && report.projectId === projectId) setDetail(report);
          }}
        >
          查看详情 / 照片
        </Button>
        {!mobile && onEdit && permission.edit ? (
          <Button size="sm" variant="outline" onClick={() => onEdit(report)}>
            编辑日报
          </Button>
        ) : null}
        {!mobile && onTransition ? (
          <>
            {permission.submit && caps?.canSubmit ? (
              <Button
                size="sm"
                disabled={transitionPending}
                onClick={() => onTransition(report, "submitted")}
              >
                提交
              </Button>
            ) : null}
            {permission.approve && caps?.canReview ? (
              <>
                <Button
                  size="sm"
                  disabled={transitionPending}
                  onClick={() => onTransition(report, "approved")}
                >
                  审核
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={transitionPending}
                  onClick={() => onTransition(report, "rejected")}
                >
                  退回
                </Button>
              </>
            ) : null}
            {permission.archive && caps?.canArchive ? (
              <Button
                size="sm"
                variant="outline"
                disabled={transitionPending}
                onClick={() => onTransition(report, "locked")}
              >
                归档
              </Button>
            ) : null}
          </>
        ) : null}
        {mobile &&
          renderMobileActions?.(report, {
            canSupervisorReview: Boolean(caps?.canSupervisorReview),
          })}
      </div>
    );
  }
  return (
    <section
      className="w-full min-w-0 max-w-full space-y-3 [overflow-wrap:anywhere]"
      aria-label="施工四栏目工作区"
    >
      {mobile ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {onCreate && caps?.canCreate ? (
            <Button
              size="sm"
              disabled={!enabled}
              onClick={onCreate}
              className="h-10 rounded-xl bg-[#a65e2d] px-4 text-sm font-medium text-white shadow-[0_4px_12px_rgba(166,94,45,.22)] hover:bg-[#884a22]"
            >
              <Plus className="mr-1.5 h-4 w-4" />
              新建施工日报
            </Button>
          ) : (
            <h2 className="text-sm font-semibold text-[#5b3b2e]">
              施工日报台账
            </h2>
          )}
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant="outline"
              className="h-9 rounded-xl border-[#e5d2be] bg-white px-2.5 text-xs text-[#6b4c3b] shadow-none hover:bg-[#f7ecde]"
              disabled={
                !enabled ||
                reports.isFetching ||
                summary.isFetching ||
                capabilities.isFetching
              }
              onClick={refresh}
            >
              <RefreshCw className="mr-1 h-3.5 w-3.5" />
              刷新
            </Button>
            <Button
              size="sm"
              variant="outline"
              aria-label="施工管理帮助教程"
              title="施工管理帮助教程"
              className="h-9 rounded-xl border-[#e5d2be] bg-white px-2.5 text-xs text-[#6b4c3b] shadow-none hover:bg-[#f7ecde]"
              onClick={() => setHelpOpen(true)}
            >
              <CircleHelp className="mr-1 h-3.5 w-3.5" />
              帮助
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold">
              施工日报、现场影像与审核台账
            </h2>
            <p className="text-xs leading-5 text-muted-foreground">
              日报台账包含全部符合条件日报，现场问题只是子视图，不搬走原日报。
            </p>
          </div>
          <div className="flex items-center gap-2">
            {onCreate && caps?.canCreate ? (
              <Button size="sm" disabled={!enabled} onClick={onCreate}>
                新建施工日报
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="outline"
              aria-label="施工管理帮助教程"
              title="施工管理帮助教程"
              onClick={() => setHelpOpen(true)}
            >
              帮助
            </Button>
          </div>
        </div>
      )}
      <BusinessWorkspaceNavigation
        tabs={CONSTRUCTION_WORKSPACE_TABS}
        value={tab}
        onValueChange={setTab}
        label="施工工作区栏目"
        compactMobile={mobile}
      />
      {!Number.isInteger(projectId) || projectId <= 0 ? (
        <p
          className={
            mobile
              ? "rounded-2xl border border-[#ead9c8] bg-white p-4 text-center text-sm text-[#8f7566]"
              : "rounded-lg border p-4 text-sm"
          }
        >
          请先选择已授权项目，未选择项目不会加载施工记录。
        </p>
      ) : (
        <>
          {mobile ? (
            <div className="rounded-2xl border border-[#ead9c8] bg-white p-2.5 shadow-[0_4px_14px_rgba(71,42,30,.04)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <div className="inline-flex items-center rounded-xl bg-[#f5ebe0] p-0.5">
                    <button
                      type="button"
                      onClick={() =>
                        patchFilter({
                          dateFrom: todayInput,
                          dateTo: todayInput,
                        })
                      }
                      className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${isTodayRange ? "bg-white font-semibold text-[#9f582b] shadow-sm" : "text-[#7d6252]"}`}
                    >
                      今天
                    </button>
                    <button
                      type="button"
                      onClick={clearDates}
                      className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${isAllDates ? "bg-white font-semibold text-[#9f582b] shadow-sm" : "text-[#7d6252]"}`}
                    >
                      不限日期
                    </button>
                  </div>
                  {!isTodayRange && !isAllDates ? (
                    <span className="inline-flex items-center gap-1 rounded-lg bg-[#fff5e8] px-2 py-1 text-[0.6875rem] font-medium text-[#9f582b]">
                      <CalendarDays className="h-3 w-3 shrink-0" />
                      {mobileDateLabel}
                    </span>
                  ) : null}
                </div>
                <div className="flex items-center gap-1.5">
                  {tab === "issues" ? (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 rounded-xl border-[#e5d2be] bg-[#fffaf4] px-2.5 text-xs text-[#6b4c3b]"
                      onClick={returnToLedger}
                    >
                      在日报台账查看
                    </Button>
                  ) : null}
                  <button
                    type="button"
                    aria-expanded={mobileFilterOpen}
                    onClick={() => setMobileFilterOpen(open => !open)}
                    className={`inline-flex h-8 items-center gap-1 rounded-xl border px-2.5 text-xs font-medium transition-colors ${mobileFilterOpen || activeMobileExtraCount > 0 ? "border-[#d8a97c] bg-[#fff5e8] text-[#9f582b]" : "border-[#e5d2be] bg-[#fffaf4] text-[#6b4c3b]"}`}
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    <span>筛选</span>
                    {activeMobileExtraCount > 0 ? (
                      <span className="rounded-full bg-[#a65e2d] px-1.5 py-0.5 text-[0.625rem] leading-none font-semibold text-white">
                        {activeMobileExtraCount}
                      </span>
                    ) : null}
                    {mobileFilterOpen ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              </div>
              {!mobileFilterOpen &&
              (selectedSubmitterName ||
                filter.status !== "all" ||
                filter.keyword.trim() ||
                filter.issueScope !== "all" ||
                (filter.issuePriority ?? "all") !== "all") ? (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 border-t border-[#f4e8dc] pt-2 text-[0.6875rem]">
                  <div className="flex flex-wrap items-center gap-1">
                    {selectedSubmitterName ? (
                      <span className="rounded-md bg-[#f7ede1] px-2 py-0.5 text-[#6d4934]">
                        提交人：{selectedSubmitterName}
                      </span>
                    ) : null}
                    {filter.status !== "all" ? (
                      <span className="rounded-md bg-[#f7ede1] px-2 py-0.5 text-[#6d4934]">
                        状态：{getBusinessStatusLabel(filter.status)}
                      </span>
                    ) : null}
                    {filter.issueScope !== "all" ? (
                      <span className="rounded-md bg-[#f7ede1] px-2 py-0.5 text-[#6d4934]">
                        范围：
                        {
                          {
                            all: "全部",
                            recorded: "有记录",
                            quality: "问题记录",
                            safety: "历史安全",
                            unreplied: "未回复",
                            replied: "已回复",
                          }[filter.issueScope]
                        }
                      </span>
                    ) : null}
                    {(filter.issuePriority ?? "all") !== "all" ? (
                      <span className="rounded-md bg-[#f7ede1] px-2 py-0.5 text-[#6d4934]">
                        等级：
                        {
                          {
                            all: "全部",
                            urgent: "紧急",
                            normal: "一般",
                            unclassified: "未分级",
                          }[filter.issuePriority ?? "all"]
                        }
                      </span>
                    ) : null}
                    {filter.keyword.trim() ? (
                      <span className="rounded-md bg-[#f7ede1] px-2 py-0.5 text-[#6d4934]">
                        关键词：{filter.keyword.trim()}
                      </span>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    className="font-medium text-[#9f582b]"
                    onClick={() =>
                      setFilters(current => ({
                        ...current,
                        [tab]: initialFilter(tab),
                      }))
                    }
                  >
                    重置
                  </button>
                </div>
              ) : null}
              {mobileFilterOpen ? (
                <div className="mt-2.5 space-y-2.5 border-t border-[#f2e5d7] pt-3">
                  <div className="grid min-w-0 grid-cols-2 gap-2">
                    <div className="min-w-0">
                      <Label
                        htmlFor="construction-date-from"
                        className="text-xs text-[#6e5242]"
                      >
                        开始日期
                      </Label>
                      <Input
                        id="construction-date-from"
                        className="mt-1 h-10 w-full min-w-0 rounded-xl border-[#e6d5c3] bg-[#fffaf4] px-2.5 text-sm"
                        type="date"
                        value={filter.dateFrom}
                        max={filter.dateTo || undefined}
                        onChange={event =>
                          patchFilter({ dateFrom: event.target.value })
                        }
                      />
                    </div>
                    <div className="min-w-0">
                      <Label
                        htmlFor="construction-date-to"
                        className="text-xs text-[#6e5242]"
                      >
                        结束日期
                      </Label>
                      <Input
                        id="construction-date-to"
                        className="mt-1 h-10 w-full min-w-0 rounded-xl border-[#e6d5c3] bg-[#fffaf4] px-2.5 text-sm"
                        type="date"
                        value={filter.dateTo}
                        min={filter.dateFrom || undefined}
                        onChange={event =>
                          patchFilter({ dateTo: event.target.value })
                        }
                      />
                    </div>
                  </div>
                  <div className="grid min-w-0 grid-cols-2 gap-2">
                    <div className="min-w-0">
                      <Label
                        htmlFor="construction-submitter"
                        className="text-xs text-[#6e5242]"
                      >
                        提交管理员
                      </Label>
                      <select
                        id="construction-submitter"
                        className="mt-1 h-10 w-full min-w-0 rounded-xl border border-[#e6d5c3] bg-[#fffaf4] px-2.5 text-sm text-[#3b2118]"
                        value={filter.createdBy}
                        onChange={event =>
                          patchFilter({ createdBy: event.target.value })
                        }
                      >
                        <option value="all">全部管理员</option>
                        {submitters.data?.map(item => (
                          <option key={item.id} value={item.id}>
                            {item.name}
                          </option>
                        ))}
                      </select>
                      {submitters.isError ? (
                        <p role="alert" className="mt-1 text-xs text-rose-600">
                          管理员选项读取失败
                        </p>
                      ) : null}
                    </div>
                    <div className="min-w-0">
                      <Label
                        htmlFor="construction-status"
                        className="text-xs text-[#6e5242]"
                      >
                        日报状态
                      </Label>
                      <select
                        id="construction-status"
                        className="mt-1 h-10 w-full min-w-0 rounded-xl border border-[#e6d5c3] bg-[#fffaf4] px-2.5 text-sm text-[#3b2118] disabled:opacity-60"
                        value={filter.status}
                        disabled={tab === "review" || tab === "archive"}
                        onChange={event =>
                          patchFilter({
                            status: event.target
                              .value as ConstructionWorkspaceFilter["status"],
                          })
                        }
                      >
                        <option value="all">
                          {tab === "review"
                            ? "仅待审核"
                            : tab === "archive"
                              ? "仅已归档"
                              : "全部状态"}
                        </option>
                        {(
                          [
                            "draft",
                            "submitted",
                            "approved",
                            "rejected",
                            "locked",
                          ] as const
                        ).map(status => (
                          <option key={status} value={status}>
                            {getBusinessStatusLabel(status)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  {tab === "issues" ||
                  filter.issueScope !== "all" ||
                  (filter.issuePriority ?? "all") !== "all" ? (
                    <div className="grid min-w-0 grid-cols-2 gap-2">
                      <div className="min-w-0">
                        <Label
                          htmlFor="construction-issue-scope"
                          className="text-xs text-[#6e5242]"
                        >
                          问题范围
                        </Label>
                        <select
                          id="construction-issue-scope"
                          className="mt-1 h-10 w-full min-w-0 rounded-xl border border-[#e6d5c3] bg-[#fffaf4] px-2.5 text-sm text-[#3b2118]"
                          value={filter.issueScope}
                          onChange={event =>
                            patchFilter({
                              issueScope: event.target
                                .value as ConstructionWorkspaceFilter["issueScope"],
                            })
                          }
                        >
                          <option value="all">
                            {tab === "issues" ? "全部现场记录" : "全部日报"}
                          </option>
                          <option value="recorded">有问题 / 历史记录</option>
                          <option value="quality">问题记录</option>
                          {filter.issueScope === "safety" ? (
                            <option value="safety">历史安全资料（只读）</option>
                          ) : null}
                          <option value="unreplied">未填写审核回复</option>
                          <option value="replied">已填写审核回复</option>
                        </select>
                      </div>
                      <div className="min-w-0">
                        <Label
                          htmlFor="construction-issue-priority"
                          className="text-xs text-[#6e5242]"
                        >
                          问题等级
                        </Label>
                        <select
                          id="construction-issue-priority"
                          className="mt-1 h-10 w-full min-w-0 rounded-xl border border-[#e6d5c3] bg-[#fffaf4] px-2.5 text-sm text-[#3b2118]"
                          value={filter.issuePriority ?? "all"}
                          onChange={event =>
                            patchFilter({
                              issuePriority: event.target
                                .value as ConstructionWorkspaceFilter["issuePriority"],
                            })
                          }
                        >
                          <option value="all">全部等级</option>
                          <option value="urgent">紧急（红色）</option>
                          <option value="normal">一般（黄色）</option>
                          <option value="unclassified">历史未分级</option>
                        </select>
                      </div>
                    </div>
                  ) : null}
                  <div>
                    <Label
                      htmlFor="construction-keyword"
                      className="text-xs text-[#6e5242]"
                    >
                      关键字搜索
                    </Label>
                    <div className="relative mt-1">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9c8272]" />
                      <Input
                        id="construction-keyword"
                        className="h-10 rounded-xl border-[#e6d5c3] bg-[#fffaf4] pl-9 text-sm"
                        value={filter.keyword}
                        maxLength={100}
                        placeholder="搜索作业面、施工内容、计划或问题…"
                        onChange={event =>
                          patchFilter({ keyword: event.target.value })
                        }
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-9 rounded-xl border-[#e5d2be] bg-white text-xs text-[#6b4c3b]"
                      onClick={() =>
                        setFilters(current => ({
                          ...current,
                          [tab]: initialFilter(tab),
                        }))
                      }
                    >
                      <RotateCcw className="mr-1 h-3.5 w-3.5" />
                      重置本栏筛选
                    </Button>
                    <Button
                      size="sm"
                      className="h-9 rounded-xl bg-[#a65e2d] px-4 text-xs text-white hover:bg-[#884a22]"
                      onClick={() => setMobileFilterOpen(false)}
                    >
                      完成
                    </Button>
                  </div>
                </div>
              ) : null}
              {filter.dateFrom &&
              filter.dateTo &&
              filter.dateFrom > filter.dateTo ? (
                <p role="alert" className="mt-2 text-xs text-rose-600">
                  开始日期不能晚于结束日期
                </p>
              ) : null}
            </div>
          ) : (
            <Card className="gap-0 py-0">
              <CardContent className="space-y-2 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <p>
                    <strong>{columnLabel}范围：</strong>
                    {COLUMN_SCOPE[tab]} · {dateRangeText}
                  </p>
                  {tab === "issues" ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={returnToLedger}
                    >
                      在日报台账查看
                    </Button>
                  ) : null}
                </div>
                <div
                  className={`grid min-w-0 grid-cols-[repeat(auto-fit,minmax(8.75rem,1fr))] gap-2 [&>div]:min-w-0 sm:grid-cols-2 ${tab === "issues" || filter.issueScope !== "all" || (filter.issuePriority ?? "all") !== "all" ? "xl:grid-cols-8" : "xl:grid-cols-6"}`}
                >
                  <div className="flex min-w-0 flex-col items-center justify-center text-center">
                    <Label
                      htmlFor="construction-date-from"
                      className="whitespace-nowrap text-center"
                    >
                      日报开始日期
                    </Label>
                    <Input
                      id="construction-date-from"
                      className="mt-1 h-11 w-full min-w-0 max-w-full px-2 text-center text-base sm:h-9 sm:text-sm"
                      type="date"
                      value={filter.dateFrom}
                      max={filter.dateTo || undefined}
                      onChange={event =>
                        patchFilter({ dateFrom: event.target.value })
                      }
                    />
                  </div>
                  <div className="flex min-w-0 flex-col items-center justify-center text-center">
                    <Label
                      htmlFor="construction-date-to"
                      className="whitespace-nowrap text-center"
                    >
                      日报结束日期
                    </Label>
                    <Input
                      id="construction-date-to"
                      className="mt-1 h-11 w-full min-w-0 max-w-full px-2 text-center text-base sm:h-9 sm:text-sm"
                      type="date"
                      value={filter.dateTo}
                      min={filter.dateFrom || undefined}
                      onChange={event =>
                        patchFilter({ dateTo: event.target.value })
                      }
                    />
                  </div>
                  <div>
                    <Label htmlFor="construction-submitter">提交管理员</Label>
                    <select
                      id="construction-submitter"
                      className={`${selectClass} mt-1`}
                      value={filter.createdBy}
                      onChange={event =>
                        patchFilter({ createdBy: event.target.value })
                      }
                    >
                      <option value="all">全部管理员</option>
                      {submitters.data?.map(item => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                    {submitters.isError ? (
                      <p role="alert" className="text-xs">
                        管理员选项读取失败
                      </p>
                    ) : null}
                  </div>
                  <div>
                    <Label htmlFor="construction-status">日报状态</Label>
                    <select
                      id="construction-status"
                      className={`${selectClass} mt-1`}
                      value={filter.status}
                      disabled={tab === "review" || tab === "archive"}
                      onChange={event =>
                        patchFilter({
                          status: event.target
                            .value as ConstructionWorkspaceFilter["status"],
                        })
                      }
                    >
                      <option value="all">
                        {tab === "review"
                          ? "仅待审核"
                          : tab === "archive"
                            ? "仅已归档"
                            : "全部状态"}
                      </option>
                      {(
                        [
                          "draft",
                          "submitted",
                          "approved",
                          "rejected",
                          "locked",
                        ] as const
                      ).map(status => (
                        <option key={status} value={status}>
                          {getBusinessStatusLabel(status)}
                        </option>
                      ))}
                    </select>
                  </div>
                  {tab === "issues" || filter.issueScope !== "all" ? (
                    <div>
                      <Label htmlFor="construction-issue-scope">
                        问题视图范围
                      </Label>
                      <select
                        id="construction-issue-scope"
                        className={`${selectClass} mt-1`}
                        value={filter.issueScope}
                        onChange={event =>
                          patchFilter({
                            issueScope: event.target
                              .value as ConstructionWorkspaceFilter["issueScope"],
                          })
                        }
                      >
                        <option value="all">
                          {tab === "issues" ? "全部现场记录" : "全部日报"}
                        </option>
                        <option value="recorded">有问题 / 历史记录</option>
                        <option value="quality">问题记录</option>
                        {filter.issueScope === "safety" ? (
                          <option value="safety">历史安全资料（只读）</option>
                        ) : null}
                        <option value="unreplied">未填写审核回复</option>
                        <option value="replied">已填写审核回复</option>
                      </select>
                    </div>
                  ) : null}
                  {tab === "issues" ||
                  (filter.issuePriority ?? "all") !== "all" ? (
                    <div>
                      <Label htmlFor="construction-issue-priority">
                        问题等级
                      </Label>
                      <select
                        id="construction-issue-priority"
                        className={`${selectClass} mt-1`}
                        value={filter.issuePriority ?? "all"}
                        onChange={event =>
                          patchFilter({
                            issuePriority: event.target
                              .value as ConstructionWorkspaceFilter["issuePriority"],
                          })
                        }
                      >
                        <option value="all">全部等级</option>
                        <option value="urgent">紧急（红色）</option>
                        <option value="normal">一般（黄色）</option>
                        <option value="unclassified">历史未分级</option>
                      </select>
                    </div>
                  ) : null}
                  <div className="col-span-2">
                    <Label htmlFor="construction-keyword">关键字查询</Label>
                    <Input
                      id="construction-keyword"
                      className="mt-1"
                      value={filter.keyword}
                      maxLength={100}
                      placeholder="作业面、施工内容、计划、问题或回复"
                      onChange={event =>
                        patchFilter({ keyword: event.target.value })
                      }
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-10 w-full sm:h-9 sm:w-auto"
                    onClick={() =>
                      patchFilter({
                        dateFrom: toChinaDateInput(),
                        dateTo: toChinaDateInput(),
                      })
                    }
                  >
                    恢复当天
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-10 w-full sm:h-9 sm:w-auto"
                    onClick={clearDates}
                  >
                    不限日期
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-10 w-full sm:h-9 sm:w-auto"
                    onClick={() =>
                      setFilters(current => ({
                        ...current,
                        [tab]: initialFilter(tab),
                      }))
                    }
                  >
                    重置本栏筛选
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-10 w-full sm:h-9 sm:w-auto"
                    disabled={
                      !enabled ||
                      reports.isFetching ||
                      summary.isFetching ||
                      capabilities.isFetching
                    }
                    onClick={refresh}
                  >
                    刷新台账
                  </Button>
                </div>
                <p className="text-xs leading-5 text-muted-foreground">
                  筛选按栏目独立保存，列表、统计、打印与导出使用同一筛选范围。
                  {tab === "archive" || tab === "review"
                    ? "本栏目默认不限业务日期。"
                    : "默认北京时间当天，查历史请选“不限日期”。"}
                </p>
                {filter.dateFrom &&
                filter.dateTo &&
                filter.dateFrom > filter.dateTo ? (
                  <p role="alert" className="text-sm text-destructive">
                    开始日期不能晚于结束日期
                  </p>
                ) : null}
              </CardContent>
            </Card>
          )}
          {capabilities.isError ? (
            <p role="alert" className="rounded border p-3 text-sm">
              操作授权暂无法读取，已隐藏操作入口；请刷新重试。
            </p>
          ) : !capabilityReady ? (
            <p role="status" className="text-xs text-muted-foreground">
              正在确认当前项目操作授权，未确认前不显示旧项目数据或开放操作。
            </p>
          ) : null}
          {mobile ? (
            <div
              className="grid grid-cols-4 divide-x divide-[#f2e5d7] rounded-2xl border border-[#ead9c8] bg-white px-1.5 py-3 shadow-[0_6px_18px_rgba(71,42,30,.05)]"
              aria-label="当前筛选汇总"
              aria-busy={enabled && !summaryReady && !summary.isError}
            >
              <div className="px-1.5 text-center">
                <p className="text-base font-bold tabular-nums text-[#3b2118]">
                  {statistics?.total ?? "—"}
                </p>
                <p className="mt-0.5 text-[0.6875rem] text-[#8f7566]">
                  筛选日报
                </p>
              </div>
              <button
                type="button"
                aria-label="下钻当前筛选待审核日报"
                disabled={!summaryReady || !statistics?.submitted}
                onClick={drillReview}
                className="px-1.5 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed"
              >
                <p
                  className={`text-base font-bold tabular-nums ${statistics?.submitted ? "text-[#b85c27]" : "text-[#3b2118]"}`}
                >
                  {statistics?.submitted ?? "—"}
                </p>
                <p className="mt-0.5 inline-flex items-center justify-center gap-0.5 text-[0.6875rem] text-[#8f7566]">
                  <span>待审核</span>
                  {statistics?.submitted ? (
                    <ChevronRight className="h-3 w-3 text-[#b85c27]" />
                  ) : null}
                </p>
              </button>
              <div className="px-1.5 text-center">
                <p className="text-base font-bold tabular-nums text-[#3b2118]">
                  {statistics?.locked ?? "—"}
                  <span className="mx-0.5 text-xs font-normal text-[#b39b8b]">
                    /
                  </span>
                  {statistics?.rejected ?? "—"}
                </p>
                <p className="mt-0.5 text-[0.6875rem] text-[#8f7566]">
                  归档/退回
                </p>
              </div>
              <div className="px-1.5 text-center">
                <p className="text-base font-bold tabular-nums text-[#3b2118]">
                  {statistics ? `${statistics.averageProgressPercent}%` : "—"}
                </p>
                <p className="mt-0.5 text-[0.6875rem] text-[#8f7566]">
                  平均进度
                </p>
              </div>
            </div>
          ) : (
            <div
              className="grid grid-cols-2 gap-2 lg:grid-cols-4"
              aria-label="当前筛选汇总"
              aria-busy={enabled && !summaryReady && !summary.isError}
            >
              <Card className="gap-0 py-0">
                <CardContent className="p-2">
                  <p className="text-xs text-muted-foreground">当前筛选日报</p>
                  <p className="text-lg font-semibold tabular-nums">
                    {statistics?.total ?? "—"}
                  </p>
                </CardContent>
              </Card>
              <button
                type="button"
                aria-label="下钻当前筛选待审核日报"
                disabled={!summaryReady || !statistics?.submitted}
                onClick={drillReview}
                className="rounded-xl border bg-card p-2 text-left shadow-sm focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed"
              >
                <p className="text-xs text-muted-foreground">
                  待审核日报 · 点击下钻
                </p>
                <p className="text-lg font-semibold tabular-nums">
                  {statistics?.submitted ?? "—"}
                </p>
              </button>
              <Card className="gap-0 py-0">
                <CardContent className="p-2">
                  <p className="text-xs text-muted-foreground">
                    已归档 / 已退回
                  </p>
                  <p className="text-lg font-semibold tabular-nums">
                    {statistics?.locked ?? "—"} / {statistics?.rejected ?? "—"}
                  </p>
                </CardContent>
              </Card>
              <Card className="gap-0 py-0">
                <CardContent className="p-2">
                  <p className="text-xs text-muted-foreground">
                    平均申报累计进度
                  </p>
                  <p className="text-lg font-semibold tabular-nums">
                    {statistics ? `${statistics.averageProgressPercent}%` : "—"}
                  </p>
                </CardContent>
              </Card>
            </div>
          )}
          {tab === "issues" ? (
            <div
              className="flex flex-wrap items-center gap-2 text-xs"
              aria-label="当前筛选问题等级汇总"
            >
              <span className="rounded-md border border-red-200 bg-red-100 px-2 py-1 font-semibold text-red-900">
                紧急 {statistics?.urgentIssues ?? "—"} 份
              </span>
              <span className="rounded-md border border-yellow-200 bg-yellow-100 px-2 py-1 font-semibold text-yellow-900">
                一般 {statistics?.normalIssues ?? "—"} 份
              </span>
              <span className="text-muted-foreground">
                未分级 {statistics?.unclassifiedIssues ?? "—"} 份 ·
                等级按填报选择，不代表整改结论
              </span>
            </div>
          ) : null}
          {summary.isError ? (
            <p
              role="alert"
              className="flex flex-wrap items-center gap-2 text-sm text-destructive"
            >
              汇总读取失败，— 表示未知而非 0；请重试，不影响已成功读取的列表。
              <Button
                size="sm"
                variant="outline"
                disabled={!enabled || summary.isFetching}
                onClick={() => void summary.refetch()}
              >
                重试汇总
              </Button>
            </p>
          ) : !summaryReady && enabled ? (
            <p role="status" className="text-xs text-muted-foreground">
              正在读取当前筛选汇总，— 表示尚未确认。
            </p>
          ) : null}
          {mobile ? (
            <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <h3
                  className="text-sm font-semibold text-[#3b2118]"
                  aria-label="当前栏目列表标题"
                >
                  {columnLabel}
                </h3>
                <span className="rounded-full bg-[#efe2d2] px-2 py-0.5 text-[0.6875rem] font-medium tabular-nums text-[#6d4934]">
                  {listReady ? `${rows.length} 份` : "—"}
                </span>
                <span className="text-[0.6875rem] text-[#8f7566]">
                  {mobileDateLabel}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {caps?.canPrint ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 rounded-lg border-[#e5d2be] bg-white px-2.5 text-xs text-[#6b4c3b] shadow-none hover:bg-[#f7ecde]"
                    disabled={!listReady || outputBusy}
                    onClick={() => void beginOutput("print")}
                  >
                    <Printer className="mr-1 h-3.5 w-3.5" />
                    打印
                  </Button>
                ) : null}
                {caps?.canExport ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 rounded-lg border-[#e5d2be] bg-white px-2.5 text-xs text-[#6b4c3b] shadow-none hover:bg-[#f7ecde]"
                    disabled={!listReady || outputBusy}
                    onClick={() => void beginOutput("export")}
                  >
                    <Download className="mr-1 h-3.5 w-3.5" />
                    导出 CSV
                  </Button>
                ) : null}
                {outputBusy ? (
                  <span role="status" className="text-xs text-[#8f7566]">
                    生成中…
                  </span>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-semibold" aria-label="当前栏目列表标题">
                  {columnLabel}列表 · 当前 {listReady ? rows.length : "—"} 份
                </h3>
                <p className="text-xs text-muted-foreground">
                  {dateRangeText} · 日期倒序 · 平均申报值非项目实际综合进度
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {caps?.canPrint ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!listReady || outputBusy}
                    onClick={() => void beginOutput("print")}
                  >
                    批量打印当前筛选日报
                  </Button>
                ) : null}
                {caps?.canExport ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!listReady || outputBusy}
                    onClick={() => void beginOutput("export")}
                  >
                    导出当前筛选 CSV
                  </Button>
                ) : null}
                {outputBusy ? (
                  <span role="status" className="text-sm">
                    正在读取受控输出…
                  </span>
                ) : null}
              </div>
            </div>
          )}
          {reports.isError ? (
            <div
              role="alert"
              className={
                mobile
                  ? "rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900"
                  : "rounded border p-4 text-sm"
              }
            >
              施工数据读取失败，不能视为空台账。请确认授权后点击“刷新
              {mobile ? "" : "台账"}”。
            </div>
          ) : enabled && !listReady ? (
            <p
              role="status"
              className={
                mobile
                  ? "rounded-2xl border border-[#ead9c8] bg-white p-5 text-center text-sm text-[#8f7566]"
                  : "rounded border p-4 text-sm"
              }
            >
              正在读取当前栏目真实施工日报…
            </p>
          ) : listReady && !rows.length ? (
            mobile ? (
              <div className="rounded-2xl border border-dashed border-[#dfc9b3] bg-[#fffaf4] px-5 py-7 text-center">
                <span className="mx-auto grid h-11 w-11 place-items-center rounded-2xl bg-[#f5e6d5] text-[#a65e2d]">
                  <FileText className="h-5 w-5" />
                </span>
                <p className="mt-3 text-sm font-semibold text-[#4a2c1f]">
                  {isTodayRange
                    ? "今日暂无施工日报"
                    : `${columnLabel}暂无符合条件的日报`}
                </p>
                <p className="mt-1 text-xs leading-5 text-[#8f7566]">
                  当前筛选：{mobileDateLabel} · 不代表其他日期没有记录
                </p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  {filter.dateFrom || filter.dateTo ? (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-9 rounded-xl border-[#d9be9f] bg-white text-xs text-[#6d4934] hover:bg-[#f7ecde]"
                      onClick={clearDates}
                    >
                      查看历史日报（不限日期）
                    </Button>
                  ) : null}
                  {onCreate && caps?.canCreate ? (
                    <Button
                      size="sm"
                      className="h-9 rounded-xl bg-[#a65e2d] text-xs text-white hover:bg-[#884a22]"
                      onClick={onCreate}
                    >
                      <Plus className="mr-1 h-3.5 w-3.5" />
                      新建施工日报
                    </Button>
                  ) : null}
                </div>
              </div>
            ) : (
              <div className="space-y-2 rounded border border-dashed p-4 text-sm text-muted-foreground">
                <p>
                  {columnLabel}在 {dateRangeText}{" "}
                  按当前提交人、状态、关键词及问题范围筛选暂无日报；不代表其他日期没有日报。
                </p>
                <p className="text-xs">
                  {COLUMN_SCOPE[tab]}。不会自动切换日期或生成演示记录。
                </p>
                {filter.dateFrom || filter.dateTo ? (
                  <Button size="sm" variant="outline" onClick={clearDates}>
                    查看历史日报（不限日期）
                  </Button>
                ) : (
                  <p className="text-xs">
                    当前已不限日期，请核对提交人、状态或关键词等其他筛选条件。
                  </p>
                )}
              </div>
            )
          ) : listReady ? (
            mobile ? (
              <div className="space-y-3">
                {pagination.pageRows.map(report => (
                  <Card
                    key={report.id}
                    className="gap-0 rounded-2xl border-[#ead9c8] bg-white py-0 shadow-[0_6px_18px_rgba(71,42,30,.05)]"
                  >
                    <CardContent className="min-w-0 space-y-3 p-4">
                      <div className="flex items-start justify-between gap-2.5">
                        <h3 className="min-w-0 flex-1 whitespace-pre-wrap text-base font-semibold leading-snug text-[#3b2118]">
                          {report.workArea}
                        </h3>
                        <div className="shrink-0">
                          <BusinessStatusBadge status={report.status} />
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#7c6151]">
                        <span className="rounded-md bg-[#f6ece0] px-2 py-0.5 font-medium text-[#6d4934]">
                          {formatChinaDate(report.reportDate)}
                        </span>
                        <span className="rounded-md bg-[#f8f2ea] px-2 py-0.5">
                          {CONSTRUCTION_WEATHER[report.weather]}
                        </span>
                        <span className="rounded-md bg-[#eef6ef] px-2 py-0.5 font-medium tabular-nums text-[#2f6844]">
                          进度 {Number(report.progressPercent).toFixed(2)}%
                        </span>
                        <span className="text-[#8f7566]">
                          填报：{report.createdByName}
                        </span>
                      </div>
                      <StoredDocumentNumber record={report} />
                      <div className="rounded-xl bg-[#fcf8f2] px-3.5 py-2.5">
                        <p className="whitespace-pre-wrap text-sm leading-6 text-[#3b2118]">
                          {report.workContent}
                        </p>
                        {report.constructionPlan?.trim() ? (
                          <p className="mt-2 border-t border-[#efe4d6] pt-2 whitespace-pre-wrap text-xs leading-5 text-[#7c6151]">
                            施工计划：{report.constructionPlan}
                          </p>
                        ) : null}
                      </div>
                      {report.issueNotes?.trim() ? (
                        <div
                          className={`space-y-1.5 rounded-xl border p-3 ${report.issuePriority === "urgent" ? "border-red-200 bg-red-50/80" : report.issuePriority === "normal" ? "border-amber-200 bg-amber-50/80" : "border-[#ead9c8] bg-[#fffaf4]"}`}
                        >
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-[#5b3b2e]">
                              现场问题
                            </span>
                            <ConstructionIssuePriorityBadge
                              priority={report.issuePriority}
                              issueNotes={report.issueNotes}
                            />
                          </div>
                          <p className="whitespace-pre-wrap text-sm leading-6 text-[#3b2118]">
                            {report.issueNotes}
                          </p>
                        </div>
                      ) : null}
                      {report.safetyNotes?.trim() ? (
                        <p className="text-xs text-[#8f7566]">
                          历史安全资料已保留，可在详情查看。
                        </p>
                      ) : null}
                      {report.reviewReply ? (
                        <div className="rounded-xl border border-[#dfcfb9] bg-[#faf3e8] px-3 py-2.5">
                          <p className="whitespace-pre-wrap text-sm leading-6 text-[#4a2c1f]">
                            <span className="font-medium text-[#7b5235]">
                              主管回复：
                            </span>
                            {report.reviewReply}
                          </p>
                        </div>
                      ) : null}
                      <div className="border-t border-[#f2e6d9] pt-2.5">
                        {actions(report)}
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            ) : (
              <div
                className="w-full min-w-0 max-w-full overflow-x-auto rounded-lg border [contain:inline-size]"
                role="region"
                aria-label="施工日报可横向滚动表格"
                tabIndex={0}
              >
                <table className="w-full min-w-[1080px] table-fixed text-left text-sm">
                  <colgroup>
                    <col className="w-[140px]" />
                    <col className="w-[160px]" />
                    <col className="w-[320px]" />
                    <col className="w-[90px]" />
                    <col className="w-[200px]" />
                    <col className="w-[170px]" />
                  </colgroup>
                  <thead className="bg-muted/40">
                    <tr>
                      {[
                        "日期 / 提交人",
                        "作业面 / 天气",
                        "施工内容摘要 / 施工计划",
                        "累计进度",
                        "状态 / 问题",
                        "操作",
                      ].map(label => (
                        <th key={label} className="p-3 font-medium">
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {pagination.pageRows.map(report => (
                      <tr key={report.id} className="border-t align-top">
                        <td className="p-3">
                          {formatChinaDate(report.reportDate)}
                          <StoredDocumentNumber record={report} />
                          <p className="mt-1 text-xs text-muted-foreground">
                            {report.createdByName}
                          </p>
                        </td>
                        <td className="max-w-[280px] p-3">
                          <p className="whitespace-pre-wrap">
                            {report.workArea}
                          </p>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {CONSTRUCTION_WEATHER[report.weather]}
                          </p>
                        </td>
                        <td className="p-3">
                          <p className="whitespace-pre-wrap text-sm leading-5">
                            {pcExcerpt(report.workContent)}
                          </p>
                          <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-muted-foreground">
                            施工计划：{pcExcerpt(report.constructionPlan, 80)}
                          </p>
                          <p className="mt-1 text-xs text-muted-foreground">
                            摘要展示，完整内容见详情
                          </p>
                        </td>
                        <td className="p-3 tabular-nums">
                          {Number(report.progressPercent).toFixed(2)}%
                        </td>
                        <td className="p-3">
                          <BusinessStatusBadge status={report.status} />
                          <div className="mt-1">
                            <ConstructionIssuePriorityBadge
                              priority={report.issuePriority}
                              issueNotes={report.issueNotes}
                            />
                          </div>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {report.issueNotes?.trim() ||
                            report.safetyNotes?.trim()
                              ? report.reviewReply?.trim()
                                ? "有记录 · 已回复"
                                : "有记录 · 未回复"
                              : "未记录问题"}
                          </p>
                          {tab === "issues" && report.issueNotes?.trim() ? (
                            <p className="mt-1 whitespace-pre-wrap text-xs leading-5">
                              问题：{pcExcerpt(report.issueNotes, 90)}
                            </p>
                          ) : null}
                          {tab === "issues" && report.safetyNotes?.trim() ? (
                            <p className="mt-1 text-xs leading-5 text-muted-foreground">
                              历史安全资料见详情
                            </p>
                          ) : null}
                        </td>
                        <td className="p-3">{actions(report)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : null}
          {listReady ? (
            <FinancePagination
              page={pagination.page}
              pageSize={pagination.pageSize}
              total={pagination.total}
              onPageChange={pagination.setPage}
              onPageSizeChange={pagination.setPageSize}
              label="施工日报"
            />
          ) : null}
          {!mobile && caps && !caps.canEdit ? (
            <p className="text-xs text-muted-foreground">
              普通管理人员仅可在授权范围内新增和查看。PC
              历史编辑、提交、审核、退回、归档入口仍按原权限控制。
            </p>
          ) : null}
        </>
      )}
      <Dialog open={active && helpOpen} onOpenChange={setHelpOpen}>
        <DialogContent className="max-h-[88dvh] w-[calc(100vw-2rem)] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>施工管理帮助教程</DialogTitle>
            <DialogDescription>
              先确认项目、栏目和日期，再查看明细或输出。栏目不会搬走或更改原日报。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm leading-6">
            <section>
              <h3 className="font-semibold">1. 四个栏目看什么</h3>
              <p>
                日报台账包含全部符合条件日报，包括草稿及有问题的日报；审核待办仅看已提交待审核；现场问题仅看原日报的问题/安全记录子集；归档查询仅看已归档。问题和安全文字不代表已整改，“已回复”只代表填写了审核回复。
              </p>
            </section>
            <section>
              <h3 className="font-semibold">2. 独立日期与历史日报</h3>
              <p>
                日报台账与现场问题默认北京时间当天。审核待办、归档查询默认不限日期，以免遗漏历史待办/归档。四栏分别保存筛选；点击“不限日期”或空态“查看历史日报”只清除当前栏的日期，保留其他条件，不自动展示全历史。现场问题的“在日报台账查看”保留日期、提交人、关键词、状态，清除问题子集约束。
              </p>
            </section>
            <section>
              <h3 className="font-semibold">3. 审核状态与操作权限</h3>
              <p>
                草稿、待审核、已审核、已退回、已归档按原业务状态显示。普通管理人员仅可在授权范围内新增和查看。PC
                历史编辑、提交、审核、退回、归档入口仅对符合原权限的超级管理员显示；手机主管审核仍按原权限，服务端逐次校验。加载或错误时“—”表示未知，不是零条。
              </p>
            </section>
            <section>
              <h3 className="font-semibold">4. 打印和 CSV 范围</h3>
              <p>
                批量A4竖版打印及CSV包含当前项目、栏目、筛选的全部日报，不只当前页；超过250份按完整清单逐批输出。项目、筛选或权限变化会取消旧输出。单份详情打印重新读取本份完整日报；打印会重新核验并包含全部关联照片；CSV仅文字。打印等待全部照片加载完成，失败或取消不会标记完成。PC列表为摘要，手机正文与详情保留完整文字。
              </p>
            </section>
            <section>
              <h3 className="font-semibold">5. 快捷录入与问题等级</h3>
              <p>
                新建或编辑日报时，点击作业面右侧的常用下拉，选择本项目已保存过的作业面即可回填，也可直接手动输入。先填写当日施工内容，再填施工计划。问题记录选择“一般”（黄色）或“紧急”（红色），现场问题可按等级筛选，列表、详情、A4和CSV保持一致；空问题不显示等级，旧日报未选择等级时保持“未分级”，不自动判定。安全录入口已移除，历史安全内容仍在详情及输出中保留，修改其他字段不会清空旧内容。
              </p>
            </section>
          </div>
          <DialogFooter>
            <Button onClick={() => setHelpOpen(false)}>知道了</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={
          enabled &&
          capabilityReady &&
          Boolean(detail) &&
          detail?.projectId === projectId
        }
        onOpenChange={open => {
          if (!open) setDetail(null);
        }}
      >
        <DialogContent className="max-h-[92dvh] w-[calc(100vw-2rem)] max-w-5xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>施工日报详情</DialogTitle>
            <DialogDescription>
              只读集中查看日报、审核人及时间、完整问题与回复、关联照片；详情不授予编辑或审核权限。
            </DialogDescription>
          </DialogHeader>
          {enabled &&
          capabilityReady &&
          detail &&
          detail.projectId === projectId ? (
            <ConstructionReportDetail
              report={detail}
              active={active}
              projectName={projectName}
            />
          ) : null}
          <DialogFooter>
            {enabled &&
            detail &&
            detail.projectId === projectId &&
            caps?.canPrint ? (
              <Button
                variant="outline"
                disabled={outputBusy}
                onClick={() => void printDetail(detail)}
              >
                {outputBusy ? "正在生成…" : "打印本份日报"}
              </Button>
            ) : null}
            <Button onClick={() => setDetail(null)}>关闭详情</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={active && Boolean(outputPlan)}
        onOpenChange={open => {
          if (!open && !outputBusy) setOutputPlan(null);
        }}
      >
        <DialogContent className="max-h-[90dvh] w-[calc(100vw-2rem)] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              施工日报受控分批{outputPlan?.action === "print" ? "打印" : "导出"}
            </DialogTitle>
            <DialogDescription>
              全部筛选超过250份，已生成覆盖全部记录的清单。请逐批操作；未生成的批次不会标记完成。打印“已送交”仅说明打开打印对话框，请核对是否实际完成。可重复输出或关闭后重新生成清单。
            </DialogDescription>
          </DialogHeader>
          {outputPlan ? (
            <div className="space-y-3">
              <p className="text-sm">
                全筛选 {outputPlan.total} 份 / {outputPlan.batches.length}{" "}
                批；已生成 {outputPlan.completed.length} 批。
              </p>
              <p className="whitespace-pre-wrap text-xs text-muted-foreground">
                {outputPlan.filterText}
              </p>
              {outputPlan.batches.map(batch => (
                <div
                  key={batch.batch}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border p-3"
                >
                  <p className="text-sm">
                    第 {batch.batch} 批 · 第 {batch.from}–{batch.to} 份（
                    {batch.ids.length} 份）
                    {outputPlan.completed.includes(batch.batch)
                      ? " · 已生成"
                      : " · 未生成"}
                  </p>
                  <Button
                    size="sm"
                    disabled={outputBusy}
                    onClick={() => void outputBatch(outputPlan, batch)}
                  >
                    {outputPlan.action === "print" ? "打印" : "导出"}第{" "}
                    {batch.batch} 批
                  </Button>
                </div>
              ))}
            </div>
          ) : null}
          <DialogFooter>
            <Button
              variant="outline"
              disabled={outputBusy}
              onClick={() => setOutputPlan(null)}
            >
              关闭清单
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
