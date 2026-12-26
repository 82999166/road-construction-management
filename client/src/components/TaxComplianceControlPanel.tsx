import {
  FinancePagination,
  useFinancePagination,
} from "@/components/FinanceWorkspaceNavigation";
import {
  taxScopeKey,
  useTaxDraft,
  useTaxDirtyReport,
  useTaxScopeAlive,
} from "@/components/TaxAccountingDraftState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { FinancialLedgerPrintPreviewDialog } from "@/components/FinancialLedgerPrintPreviewDialog";
import {
  Dialog,
  DialogContent,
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
import { Textarea } from "@/components/ui/textarea";
import { trpc } from "@/lib/trpc";
import { getUserFacingErrorMessage } from "@/lib/userFacingError";
import {
  BadgeCheck,
  Calculator,
  FileText,
  MapPinned,
  Plus,
  Printer,
  Send,
  Stamp,
} from "lucide-react";
import { useState } from "react";
import { formatAmount } from "@shared/numberFormat";
import { toast } from "sonner";

const money = (value: string | number | null | undefined) =>
  value === null || value === undefined
    ? "未确认"
    : `¥${formatAmount(value)}`;
const label: Record<string, string> = {
  draft: "草稿",
  reviewed: "已复核",
  handed_off: "已交接",
  receipt_recorded: "已登记回执",
  pending_review: "待复核",
  confirmed: "已确认",
  ready_for_handoff: "待交接",
  not_applicable: "不适用",
  void: "已作废",
  resident_wage_salary: "居民工资薪金",
  labor_remuneration: "劳务报酬",
  nonresident_wage_salary: "非居民工资薪金",
  manual_review: "待人工分类",
};

/**
 * 专业税务资料控制面板：居民工资薪金可显示基于真实工资事实的累计预扣辅助测算；
 * 合同印花税和跨地区建筑服务仅维护资料与外部回执，不在浏览器或服务端伪造申报结论。
 */
export interface TaxComplianceControlPanelProps {
  projectId: number;
  period: string;
  projectLabel?: string;
  enabled?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  onConfigure?: () => void;
}

export default function TaxComplianceControlPanel(
  props: TaxComplianceControlPanelProps
) {
  return (
    <TaxComplianceScope
      key={taxScopeKey(props.projectId, props.period)}
      {...props}
    />
  );
}

function TaxComplianceScope({
  projectId,
  period,
  projectLabel,
  enabled = true,
  onDirtyChange,
  onConfigure,
}: TaxComplianceControlPanelProps) {
  const scopeKey = taxScopeKey(projectId, period);
  const alive = useTaxScopeAlive();
  const utils = trpc.useUtils();
  const workspace = trpc.finance.taxWorkspace.useQuery(
    { projectId, period },
    { enabled: enabled && Boolean(projectId) }
  );
  const [payrollOpen, setPayrollOpen] = useState(false);
  const [contractOpen, setContractOpen] = useState(false);
  const [crossOpen, setCrossOpen] = useState(false);
  const [printBook, setPrintBook] = useState<
    "payroll" | "contract" | "cross" | null
  >(null);
  const [receipt, setReceipt] = useState<{
    kind: "payroll" | "contract" | "cross";
    id: number;
  } | null>(null);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const receiptForm = useTaxDraft("");
  const { draft: reference, setDraft: setReference } = receiptForm;
  const payrollForm = useTaxDraft({
    workerId: "",
    incomeType: "resident_wage_salary" as
      | "resident_wage_salary"
      | "labor_remuneration"
      | "nonresident_wage_salary"
      | "manual_review",
    cumulativeExemptIncome: "0",
    employmentMonths: "0",
    cumulativeSocialInsuranceDeduction: "0",
    cumulativeSpecialAdditionalDeduction: "0",
    cumulativeOtherDeduction: "0",
    cumulativeTaxWithheldBefore: "0",
    externallyWithheldThisPeriod: "",
    externalReference: "",
    reviewNote: "",
  });
  const { draft: payrollDraft, setDraft: setPayrollDraft } = payrollForm;
  const contractForm = useTaxDraft({
    contractId: "",
    taxItem: "",
    taxBaseAmount: "",
    referenceTaxRate: "",
    professionallyConfirmedTaxAmount: "",
    paymentReference: "",
    reviewNote: "",
  });
  const { draft: contractDraft, setDraft: setContractDraft } = contractForm;
  const crossForm = useTaxDraft({
    projectRegistrationReference: "",
    revenueIncludingTaxAmount: "",
    subcontractDeductionAmount: "",
    subcontractDeductionReference: "",
    prepaidVatAmount: "",
    taxPaymentReference: "",
    reviewNote: "",
  });
  const { draft: crossDraft, setDraft: setCrossDraft } = crossForm;
  const invalidate = async () => {
    await utils.finance.taxWorkspace.invalidate({ projectId, period });
  };
  const payrollSave = trpc.finance.savePayrollTaxWithholdingEntry.useMutation({
    onMutate: () => payrollForm.capture(),
    onSuccess: async result => {
      if (!alive.current) return;
      payrollForm.commitAndReset();
      toast.success(
        result.calculation.isResidentWageCalculation
          ? `已生成辅助测算，本期预计预扣 ${money(result.calculation.calculatedCurrentWithholding)}`
          : "已按真实工资来源保存待专业复核资料"
      );
      setPayrollOpen(false);
      await invalidate();
    },
    onError: error =>
      toast.error(
        getUserFacingErrorMessage(error, "税务辅助操作未完成，请稍后重试")
      ),
  });
  const payrollTransition =
    trpc.finance.transitionPayrollTaxWithholdingEntry.useMutation({
      onSuccess: async () => {
        if (!alive.current) return;
        receiptForm.load("");
        toast.success("薪税资料状态已更新");
        setReceipt(null);
        setReceiptOpen(false);
        await invalidate();
      },
      onError: error =>
        toast.error(
          getUserFacingErrorMessage(error, "税务辅助操作未完成，请稍后重试")
        ),
    });
  const contractSave = trpc.finance.saveContractTaxRegistration.useMutation({
    onMutate: () => contractForm.capture(),
    onSuccess: async () => {
      if (!alive.current) return;
      contractForm.commitAndReset();
      toast.success("合同印花税资料已建立");
      setContractOpen(false);
      await invalidate();
    },
    onError: error =>
      toast.error(
        getUserFacingErrorMessage(error, "税务辅助操作未完成，请稍后重试")
      ),
  });
  const contractTransition =
    trpc.finance.transitionContractTaxRegistration.useMutation({
      onSuccess: async () => {
        if (!alive.current) return;
        receiptForm.load("");
        toast.success("合同税费资料状态已更新");
        setReceipt(null);
        setReceiptOpen(false);
        await invalidate();
      },
      onError: error =>
        toast.error(
          getUserFacingErrorMessage(error, "税务辅助操作未完成，请稍后重试")
        ),
    });
  const crossSave =
    trpc.finance.saveCrossRegionConstructionTaxLedger.useMutation({
      onMutate: () => crossForm.capture(),
      onSuccess: async () => {
        if (!alive.current) return;
        crossForm.commit();
        toast.success("跨地区预缴资料已保存");
        setCrossOpen(false);
        await invalidate();
      },
      onError: error =>
        toast.error(
          getUserFacingErrorMessage(error, "税务辅助操作未完成，请稍后重试")
        ),
    });
  const crossTransition =
    trpc.finance.transitionCrossRegionConstructionTaxLedger.useMutation({
      onSuccess: async () => {
        if (!alive.current) return;
        receiptForm.load("");
        toast.success("跨地区预缴资料状态已更新");
        setReceipt(null);
        setReceiptOpen(false);
        await invalidate();
      },
      onError: error =>
        toast.error(
          getUserFacingErrorMessage(error, "税务辅助操作未完成，请稍后重试")
        ),
    });
  const pending =
    payrollSave.isPending ||
    payrollTransition.isPending ||
    contractSave.isPending ||
    contractTransition.isPending ||
    crossSave.isPending ||
    crossTransition.isPending;
  const dirty =
    payrollForm.dirty ||
    contractForm.dirty ||
    crossForm.dirty ||
    receiptForm.dirty;
  useTaxDirtyReport(dirty || pending, onDirtyChange);
  const payrollPagination = useFinancePagination(
    workspace.data?.payrollTaxEntries ?? [],
    scopeKey
  );
  const contractPagination = useFinancePagination(
    workspace.data?.contractTaxEntries ?? [],
    scopeKey
  );
  const discardDrafts = () => {
    if (
      dirty &&
      !window.confirm("放弃当前范围未保存的专业复核输入？已保存台账不会删除。")
    )
      return;
    payrollForm.reset();
    contractForm.reset();
    crossForm.reset();
    receiptForm.reset();
    setPayrollOpen(false);
    setContractOpen(false);
    setCrossOpen(false);
    setReceipt(null);
    setReceiptOpen(false);
  };
  const openReceipt = (next: NonNullable<typeof receipt>) => {
    if (
      receiptForm.dirty &&
      (next.kind !== receipt?.kind || next.id !== receipt?.id) &&
      !window.confirm("放弃未保存的回执引用并打开另一条资料？")
    )
      return;
    if (next.kind !== receipt?.kind || next.id !== receipt?.id)
      receiptForm.load("");
    setReceipt(next);
    setReceiptOpen(true);
  };
  const profile = workspace.data?.projectProfile;
  const pendingContracts = (workspace.data?.contracts ?? []).filter(
    contract =>
      !(workspace.data?.contractTaxEntries ?? []).some(
        entry => entry.contractId === contract.id
      )
  );
  const payrollRows = (workspace.data?.payrollTaxEntries ?? []).map(entry => {
    const worker = workspace.data?.workers?.find(
      item => item.id === entry.workerId
    );
    return {
      id: String(entry.id),
      cells: [
        worker?.realName ?? `人员#${entry.workerId}`,
        label[entry.incomeType],
        money(entry.sourceGrossIncome),
        money(entry.cumulativeTaxableIncome),
        entry.calculatedCurrentWithholding === null
          ? "不自动测算"
          : money(entry.calculatedCurrentWithholding),
        entry.externallyWithheldThisPeriod === null
          ? "未录入"
          : money(entry.externallyWithheldThisPeriod),
        label[entry.status],
      ],
    };
  });
  const payrollWithholding = (workspace.data?.payrollTaxEntries ?? [])
    .filter(entry => entry.status !== "void")
    .reduce(
      (sum, entry) => sum + Number(entry.calculatedCurrentWithholding ?? 0),
      0
    );
  const contractRows = (workspace.data?.contractTaxEntries ?? []).map(
    entry => ({
      id: String(entry.id),
      cells: [
        entry.contractNoSnapshot,
        entry.counterpartyNameSnapshot,
        money(entry.contractAmountSnapshot),
        entry.taxItem ?? "待确认税目",
        entry.taxBaseAmount === null ? "未录入" : money(entry.taxBaseAmount),
        entry.professionallyConfirmedTaxAmount === null
          ? "未确认"
          : money(entry.professionallyConfirmedTaxAmount),
        label[entry.status],
      ],
    })
  );
  const contractConfirmedTax = (workspace.data?.contractTaxEntries ?? [])
    .filter(entry => entry.status !== "void")
    .reduce(
      (sum, entry) => sum + Number(entry.professionallyConfirmedTaxAmount ?? 0),
      0
    );
  const crossLedger = workspace.data?.crossRegionLedger;
  const crossRows = crossLedger
    ? [
        {
          id: String(crossLedger.id),
          cells: [
            crossLedger.projectRegistrationReference ?? "待补充",
            money(crossLedger.revenueIncludingTaxAmount),
            money(crossLedger.subcontractDeductionAmount),
            crossLedger.subcontractDeductionReference ?? "待补充",
            money(crossLedger.prepaidVatAmount),
            crossLedger.taxPaymentReference ?? "待补充",
            label[crossLedger.status],
          ],
        },
      ]
    : [];
  const submitReceipt = () => {
    if (!enabled || !receipt || !reference.trim() || pending) return;
    if (receipt.kind === "payroll")
      payrollTransition.mutate({
        id: receipt.id,
        projectId,
        targetStatus: "receipt_recorded",
        externalReference: reference.trim(),
        evidenceId: null,
        reviewNote: null,
      });
    if (receipt.kind === "contract")
      contractTransition.mutate({
        id: receipt.id,
        projectId,
        targetStatus: "receipt_recorded",
        paymentReference: reference.trim(),
        paymentEvidenceId: null,
        reviewNote: null,
      });
    if (receipt.kind === "cross")
      crossTransition.mutate({
        id: receipt.id,
        projectId,
        targetStatus: "receipt_recorded",
        taxPaymentReference: reference.trim(),
        taxPaymentEvidenceId: null,
        reviewNote: null,
      });
  };

  return (
    <Card className="border-violet-200 bg-violet-50/20 shadow-sm">
      <CardHeader className="flex flex-col gap-3 space-y-0 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <p className="text-xs font-semibold tracking-[0.12em] text-violet-800">
            薪税 · 合同税费 · 跨地区建筑
          </p>
          <CardTitle className="mt-1 text-base">专业复核辅助控制</CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            当前项目：{projectLabel || `项目 #${projectId}`} · 当前月份：
            {period}；合同税费为项目级档案
          </p>
          <CardDescription className="mt-1 max-w-4xl">
            居民工资薪金仅按已审核/已付款工资事实和已录入扣除资料做累计预扣辅助测算；合同印花税与跨地区预缴只准备资料、回执和审计链。实际税种判断、申报与缴税由持证人员在正式系统完成。
          </CardDescription>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          <Button
            size="sm"
            variant="outline"
            disabled={!enabled || !profile}
            onClick={() => {
              setPayrollOpen(true);
            }}
          >
            <Calculator className="mr-1.5 h-4 w-4" />
            薪税测算
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={!enabled || !profile || !pendingContracts.length}
            onClick={() => {
              setContractOpen(true);
            }}
          >
            <Stamp className="mr-1.5 h-4 w-4" />
            合同税费
          </Button>
          <Button
            size="sm"
            disabled={!enabled || !profile?.crossRegionConstruction}
            onClick={() => {
              const ledger = workspace.data?.crossRegionLedger;
              if (!crossForm.dirty)
                crossForm.load({
                  projectRegistrationReference:
                    ledger?.projectRegistrationReference ?? "",
                  revenueIncludingTaxAmount: ledger?.revenueIncludingTaxAmount
                    ? String(ledger.revenueIncludingTaxAmount)
                    : "",
                  subcontractDeductionAmount: ledger?.subcontractDeductionAmount
                    ? String(ledger.subcontractDeductionAmount)
                    : "",
                  subcontractDeductionReference:
                    ledger?.subcontractDeductionReference ?? "",
                  prepaidVatAmount: ledger?.prepaidVatAmount
                    ? String(ledger.prepaidVatAmount)
                    : "",
                  taxPaymentReference: ledger?.taxPaymentReference ?? "",
                  reviewNote: ledger?.reviewNote ?? "",
                });
              setCrossOpen(true);
            }}
          >
            <MapPinned className="mr-1.5 h-4 w-4" />
            跨地区预缴
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {dirty && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            <p>专业复核有未保存输入；切换子页保留，重新打开可继续编辑。</p>
            <Button
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={discardDrafts}
            >
              放弃复核草稿
            </Button>
          </div>
        )}
        {workspace.error ? (
          <div role="alert" className="text-sm">
            <p>
              {getUserFacingErrorMessage(
                workspace.error,
                "专业复核资料读取失败"
              )}
            </p>
            <Button
              size="sm"
              variant="outline"
              disabled={!enabled}
              onClick={() => workspace.refetch()}
            >
              重试读取
            </Button>
          </div>
        ) : workspace.isLoading ? (
          <p className="text-sm text-muted-foreground">正在读取专业复核资料…</p>
        ) : !profile ? (
          <p className="rounded-xl border border-violet-100 bg-white px-4 py-3 text-sm text-slate-600">
            请先在“内部资料”的低频配置区维护项目税务辅助档案；系统不在缺少纳税主体、项目所在地和计税方法的情况下生成薪税或跨地区税务资料。
            {onConfigure && (
              <Button
                className="mt-2"
                size="sm"
                variant="outline"
                onClick={onConfigure}
              >
                前往内部资料配置
              </Button>
            )}
          </p>
        ) : (
          <>
            <div className="overflow-x-auto rounded-xl border border-violet-100 bg-white">
              <Table className="min-w-[960px] text-xs">
                <TableHeader className="bg-violet-50">
                  <TableRow>
                    <TableHead>人员 / 收入类别</TableHead>
                    <TableHead>真实工资来源</TableHead>
                    <TableHead>累计应纳税所得额</TableHead>
                    <TableHead>本期辅助预扣</TableHead>
                    <TableHead>状态</TableHead>
                    <TableHead className="text-right">操作</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {workspace.data?.payrollTaxEntries.length ? (
                    payrollPagination.pageRows.map(entry => {
                      const worker = workspace.data?.workers?.find(
                        item => item.id === entry.workerId
                      );
                      return (
                        <TableRow key={entry.id}>
                          <TableCell>
                            <p className="font-medium">
                              {worker?.realName ?? `人员#${entry.workerId}`}
                            </p>
                            <p className="mt-1 text-[0.6875rem] text-slate-500">
                              {label[entry.incomeType]}
                            </p>
                          </TableCell>
                          <TableCell>
                            {money(entry.sourceGrossIncome)}
                            <p className="mt-1 text-[0.6875rem] text-slate-500">
                              {entry.sourceDocumentCount} 张已审/已付工资来源
                            </p>
                          </TableCell>
                          <TableCell>
                            {money(entry.cumulativeTaxableIncome)}
                            <p className="mt-1 text-[0.6875rem] text-slate-500">
                              税率{" "}
                              {entry.applicableRate === null
                                ? "待复核"
                                : `${Number(entry.applicableRate) * 100}%`}
                            </p>
                          </TableCell>
                          <TableCell>
                            {entry.calculatedCurrentWithholding === null
                              ? "不自动测算"
                              : money(entry.calculatedCurrentWithholding)}
                            <p className="mt-1 text-[0.6875rem] text-slate-500">
                              外部实际扣缴：
                              {money(entry.externallyWithheldThisPeriod)}
                            </p>
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={
                                entry.status === "receipt_recorded"
                                  ? "default"
                                  : "secondary"
                              }
                            >
                              {label[entry.status]}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-1">
                              {entry.status === "draft" ? (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() =>
                                    payrollTransition.mutate({
                                      id: Number(entry.id),
                                      projectId,
                                      targetStatus: "reviewed",
                                      externalReference: null,
                                      evidenceId: null,
                                      reviewNote: null,
                                    })
                                  }
                                >
                                  <BadgeCheck className="mr-1 h-3.5 w-3.5" />
                                  复核
                                </Button>
                              ) : null}
                              {entry.status === "reviewed" ? (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() =>
                                    payrollTransition.mutate({
                                      id: Number(entry.id),
                                      projectId,
                                      targetStatus: "handed_off",
                                      externalReference: null,
                                      evidenceId: null,
                                      reviewNote: null,
                                    })
                                  }
                                >
                                  <Send className="mr-1 h-3.5 w-3.5" />
                                  交接
                                </Button>
                              ) : null}
                              {entry.status === "handed_off" ? (
                                <Button
                                  size="sm"
                                  onClick={() => {
                                    openReceipt({
                                      kind: "payroll",
                                      id: Number(entry.id),
                                    });
                                  }}
                                >
                                  <FileText className="mr-1 h-3.5 w-3.5" />
                                  回执
                                </Button>
                              ) : null}
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  ) : (
                    <TableRow>
                      <TableCell
                        colSpan={6}
                        className="py-8 text-center text-slate-500"
                      >
                        本期未建立薪税辅助测算。建立前请确认工资条或临时日结已经审核/付款，未审核事实不会进入测算。
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
            <FinancePagination
              {...payrollPagination}
              onPageChange={payrollPagination.setPage}
              onPageSizeChange={payrollPagination.setPageSize}
              label="薪税辅助台账"
            />
            <div className="grid gap-4 xl:grid-cols-2">
              <div className="overflow-x-auto rounded-xl border border-violet-100 bg-white">
                <Table className="min-w-[720px] text-xs">
                  <TableHeader className="bg-violet-50">
                    <TableRow>
                      <TableHead>合同 / 往来方</TableHead>
                      <TableHead>合同金额快照</TableHead>
                      <TableHead>专业确认资料</TableHead>
                      <TableHead>状态 / 操作</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {workspace.data?.contractTaxEntries.length ? (
                      contractPagination.pageRows.map(entry => (
                        <TableRow key={entry.id}>
                          <TableCell>
                            <p className="font-medium">
                              {entry.contractNoSnapshot}
                            </p>
                            <p className="mt-1 text-[0.6875rem] text-slate-500">
                              {entry.counterpartyNameSnapshot}
                            </p>
                          </TableCell>
                          <TableCell>
                            {money(entry.contractAmountSnapshot)}
                          </TableCell>
                          <TableCell>
                            {entry.taxItem ?? "待确认税目"}
                            <p className="mt-1 text-[0.6875rem] text-slate-500">
                              确认税额：
                              {money(entry.professionallyConfirmedTaxAmount)}
                            </p>
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={
                                entry.status === "receipt_recorded"
                                  ? "default"
                                  : "secondary"
                              }
                            >
                              {label[entry.status]}
                            </Badge>
                            <div className="mt-2 flex gap-1">
                              {entry.status === "pending_review" ? (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() =>
                                    contractTransition.mutate({
                                      id: Number(entry.id),
                                      projectId,
                                      targetStatus: "confirmed",
                                      paymentReference: null,
                                      paymentEvidenceId: null,
                                      reviewNote: null,
                                    })
                                  }
                                >
                                  确认
                                </Button>
                              ) : null}
                              {entry.status === "confirmed" ? (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() =>
                                    contractTransition.mutate({
                                      id: Number(entry.id),
                                      projectId,
                                      targetStatus: "handed_off",
                                      paymentReference: null,
                                      paymentEvidenceId: null,
                                      reviewNote: null,
                                    })
                                  }
                                >
                                  交接
                                </Button>
                              ) : null}
                              {entry.status === "handed_off" ? (
                                <Button
                                  size="sm"
                                  onClick={() => {
                                    openReceipt({
                                      kind: "contract",
                                      id: Number(entry.id),
                                    });
                                  }}
                                >
                                  回执
                                </Button>
                              ) : null}
                            </div>
                          </TableCell>
                        </TableRow>
                      ))
                    ) : (
                      <TableRow>
                        <TableCell
                          colSpan={4}
                          className="py-8 text-center text-slate-500"
                        >
                          暂无合同税费资料；仅可从本项目真实外包合同建立。
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
                <FinancePagination
                  {...contractPagination}
                  onPageChange={contractPagination.setPage}
                  onPageSizeChange={contractPagination.setPageSize}
                  label="合同税费资料"
                />
              </div>
              <div className="rounded-xl border border-violet-100 bg-white p-4 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-slate-900">
                      跨地区建筑服务预缴资料
                    </p>
                    <p className="mt-1 text-xs leading-5 text-slate-600">
                      项目标记为跨地区建筑服务后，登记真实项目报验、含税收入、分包扣除凭证和实际完税引用。本系统不会以历史公式自动计算预缴税额。
                    </p>
                  </div>
                  <Badge
                    variant={
                      workspace.data?.crossRegionLedger?.status ===
                      "receipt_recorded"
                        ? "default"
                        : "secondary"
                    }
                  >
                    {workspace.data?.crossRegionLedger
                      ? label[workspace.data.crossRegionLedger.status]
                      : profile.crossRegionConstruction
                        ? "待建立"
                        : "不适用"}
                  </Badge>
                </div>
                {profile.crossRegionConstruction &&
                workspace.data?.crossRegionLedger ? (
                  <dl className="mt-3 grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <dt className="text-slate-500">项目登记 / 报验引用</dt>
                      <dd className="mt-1 font-medium">
                        {workspace.data.crossRegionLedger
                          .projectRegistrationReference ?? "待补充"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">实际预缴税额</dt>
                      <dd className="mt-1 font-medium">
                        {money(
                          workspace.data.crossRegionLedger.prepaidVatAmount
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">分包扣除资料金额</dt>
                      <dd className="mt-1 font-medium">
                        {money(
                          workspace.data.crossRegionLedger
                            .subcontractDeductionAmount
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">完税/回执引用</dt>
                      <dd className="mt-1 font-medium">
                        {workspace.data.crossRegionLedger.taxPaymentReference ??
                          "待补充"}
                      </dd>
                    </div>
                  </dl>
                ) : (
                  <p className="mt-3 text-xs text-slate-600">
                    {profile.crossRegionConstruction
                      ? "请建立本期资料后由会计复核和交接。"
                      : "当前项目未标记跨地区建筑服务；如实际情况变化，请先维护项目税务辅助档案。"}
                  </p>
                )}
                {workspace.data?.crossRegionLedger?.status ===
                "pending_review" ? (
                  <Button
                    className="mt-3"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      crossTransition.mutate({
                        id: Number(workspace.data?.crossRegionLedger?.id),
                        projectId,
                        targetStatus: "ready_for_handoff",
                        taxPaymentReference: null,
                        taxPaymentEvidenceId: null,
                        reviewNote: null,
                      })
                    }
                  >
                    复核并标记待交接
                  </Button>
                ) : null}
                {workspace.data?.crossRegionLedger?.status ===
                "ready_for_handoff" ? (
                  <Button
                    className="mt-3"
                    size="sm"
                    onClick={() => {
                      openReceipt({
                        kind: "cross",
                        id: Number(workspace.data?.crossRegionLedger?.id),
                      });
                    }}
                  >
                    登记真实完税回执
                  </Button>
                ) : null}
              </div>
            </div>
          </>
        )}
      </CardContent>
      <div className="flex flex-wrap justify-end gap-2 border-t border-violet-100 px-6 pb-4 pt-3 print:hidden">
        <Button
          size="sm"
          variant="outline"
          disabled={!payrollRows.length}
          onClick={() => setPrintBook("payroll")}
        >
          <Printer className="mr-1.5 h-4 w-4" />
          打印薪税台账
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={!contractRows.length}
          onClick={() => setPrintBook("contract")}
        >
          <Printer className="mr-1.5 h-4 w-4" />
          打印合同税费台账
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={!crossRows.length}
          onClick={() => setPrintBook("cross")}
        >
          <Printer className="mr-1.5 h-4 w-4" />
          打印跨地区预缴台账
        </Button>
      </div>
      <FinancialLedgerPrintPreviewDialog
        open={enabled && printBook === "payroll"}
        onOpenChange={open => !open && setPrintBook(null)}
        title="薪税辅助台账明细与汇总表"
        projectName={profile?.projectLocation || "当前项目"}
        period={period}
        filterLabel="当前项目、当前会计期间的已建立薪税辅助资料"
        columns={[
          { label: "人员", width: "14%" },
          { label: "收入类别", width: "14%" },
          { label: "真实工资来源", width: "16%" },
          { label: "累计应纳税所得额", width: "16%" },
          { label: "本期辅助预扣", width: "14%" },
          { label: "外部实际扣缴", width: "14%" },
          { label: "状态", width: "12%" },
        ]}
        rows={payrollRows}
        summaryLabel={`合计：薪税辅助资料 ${payrollRows.length} 项；本期辅助预扣 ${money(payrollWithholding)}；实际扣缴以已登记外部事实和持证人员复核为准`}
      />
      <FinancialLedgerPrintPreviewDialog
        open={enabled && printBook === "contract"}
        onOpenChange={open => !open && setPrintBook(null)}
        title="合同税费资料明细与汇总表"
        projectName={profile?.projectLocation || "当前项目"}
        period={period}
        filterLabel="当前项目、当前会计期间的合同税费辅助资料"
        columns={[
          { label: "合同号", width: "15%" },
          { label: "往来方", width: "19%" },
          { label: "合同金额快照", width: "14%" },
          { label: "税目", width: "14%" },
          { label: "计税依据", width: "14%" },
          { label: "专业确认税额", width: "14%" },
          { label: "状态", width: "10%" },
        ]}
        rows={contractRows}
        summaryLabel={`合计：合同税费资料 ${contractRows.length} 项；已专业确认税额 ${money(contractConfirmedTax)}；实际税种判断、申报与缴税以持证人员结论为准`}
      />
      <FinancialLedgerPrintPreviewDialog
        open={enabled && printBook === "cross"}
        onOpenChange={open => !open && setPrintBook(null)}
        title="跨地区建筑预缴资料明细与汇总表"
        projectName={profile?.projectLocation || "当前项目"}
        period={period}
        filterLabel="当前项目、当前会计期间的跨地区建筑服务预缴资料"
        columns={[
          { label: "项目登记/报验引用", width: "20%" },
          { label: "含税收入", width: "14%" },
          { label: "分包扣除金额", width: "15%" },
          { label: "分包扣除凭证", width: "17%" },
          { label: "实际预缴税额", width: "14%" },
          { label: "完税/回执引用", width: "12%" },
          { label: "状态", width: "8%" },
        ]}
        rows={crossRows}
        summaryLabel={`合计：跨地区预缴资料 ${crossRows.length} 项；含税收入 ${money(crossLedger?.revenueIncludingTaxAmount)}；分包扣除 ${money(crossLedger?.subcontractDeductionAmount)}；实际预缴 ${money(crossLedger?.prepaidVatAmount)}；不自动推算预缴税额`}
      />
      <Dialog open={enabled && payrollOpen} onOpenChange={setPayrollOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>工资薪金累计预扣辅助测算</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
              仅“居民工资薪金”按累计预扣率表一辅助测算；工资收入由已审核/已付款工资条和临时日结自动汇总，专项扣除必须以员工真实申报资料为准。
            </p>
            <div>
              <Label>人员</Label>
              <Select
                value={payrollDraft.workerId}
                onValueChange={value =>
                  setPayrollDraft(current => ({ ...current, workerId: value }))
                }
              >
                <SelectTrigger className="mt-1">
                  <SelectValue placeholder="选择人员" />
                </SelectTrigger>
                <SelectContent>
                  {workspace.data?.workers?.map(worker => (
                    <SelectItem key={worker.id} value={String(worker.id)}>
                      {worker.realName} ·{" "}
                      {worker.workerCategory === "company_admin"
                        ? "管理人员"
                        : worker.workerCategory === "temporary_daily"
                          ? "临时日结"
                          : (worker.teamName ?? "劳务人员")}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label>收入类别</Label>
                <Select
                  value={payrollDraft.incomeType}
                  onValueChange={value =>
                    setPayrollDraft(current => ({
                      ...current,
                      incomeType: value as typeof current.incomeType,
                    }))
                  }
                >
                  <SelectTrigger className="mt-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="resident_wage_salary">
                      居民工资薪金
                    </SelectItem>
                    <SelectItem value="labor_remuneration">劳务报酬</SelectItem>
                    <SelectItem value="nonresident_wage_salary">
                      非居民工资薪金
                    </SelectItem>
                    <SelectItem value="manual_review">待人工分类</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>累计任职月份</Label>
                <Input
                  className="mt-1"
                  inputMode="numeric"
                  value={payrollDraft.employmentMonths}
                  onChange={event =>
                    setPayrollDraft(current => ({
                      ...current,
                      employmentMonths: event.target.value,
                    }))
                  }
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label>累计免税收入</Label>
                <Input
                  className="mt-1"
                  inputMode="decimal"
                  value={payrollDraft.cumulativeExemptIncome}
                  onChange={event =>
                    setPayrollDraft(current => ({
                      ...current,
                      cumulativeExemptIncome: event.target.value,
                    }))
                  }
                />
              </div>
              <div>
                <Label>累计社保/公积金扣除</Label>
                <Input
                  className="mt-1"
                  inputMode="decimal"
                  value={payrollDraft.cumulativeSocialInsuranceDeduction}
                  onChange={event =>
                    setPayrollDraft(current => ({
                      ...current,
                      cumulativeSocialInsuranceDeduction: event.target.value,
                    }))
                  }
                />
              </div>
              <div>
                <Label>累计专项附加扣除</Label>
                <Input
                  className="mt-1"
                  inputMode="decimal"
                  value={payrollDraft.cumulativeSpecialAdditionalDeduction}
                  onChange={event =>
                    setPayrollDraft(current => ({
                      ...current,
                      cumulativeSpecialAdditionalDeduction: event.target.value,
                    }))
                  }
                />
              </div>
              <div>
                <Label>累计其他扣除</Label>
                <Input
                  className="mt-1"
                  inputMode="decimal"
                  value={payrollDraft.cumulativeOtherDeduction}
                  onChange={event =>
                    setPayrollDraft(current => ({
                      ...current,
                      cumulativeOtherDeduction: event.target.value,
                    }))
                  }
                />
              </div>
              <div>
                <Label>累计已预扣税额</Label>
                <Input
                  className="mt-1"
                  inputMode="decimal"
                  value={payrollDraft.cumulativeTaxWithheldBefore}
                  onChange={event =>
                    setPayrollDraft(current => ({
                      ...current,
                      cumulativeTaxWithheldBefore: event.target.value,
                    }))
                  }
                />
              </div>
              <div>
                <Label>本期外部实际扣缴（可选）</Label>
                <Input
                  className="mt-1"
                  inputMode="decimal"
                  value={payrollDraft.externallyWithheldThisPeriod}
                  onChange={event =>
                    setPayrollDraft(current => ({
                      ...current,
                      externallyWithheldThisPeriod: event.target.value,
                    }))
                  }
                />
              </div>
            </div>
            <div>
              <Label>外部参考号 / 说明（可选）</Label>
              <Textarea
                className="mt-1"
                value={payrollDraft.reviewNote}
                onChange={event =>
                  setPayrollDraft(current => ({
                    ...current,
                    reviewNote: event.target.value,
                  }))
                }
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPayrollOpen(false)}>
              取消
            </Button>
            <Button
              disabled={payrollSave.isPending || !payrollDraft.workerId}
              onClick={() =>
                payrollSave.mutate({
                  projectId,
                  workerId: Number(payrollDraft.workerId),
                  period,
                  incomeType: payrollDraft.incomeType,
                  cumulativeExemptIncome: Number(
                    payrollDraft.cumulativeExemptIncome || 0
                  ),
                  employmentMonths: Number(payrollDraft.employmentMonths || 0),
                  cumulativeSocialInsuranceDeduction: Number(
                    payrollDraft.cumulativeSocialInsuranceDeduction || 0
                  ),
                  cumulativeSpecialAdditionalDeduction: Number(
                    payrollDraft.cumulativeSpecialAdditionalDeduction || 0
                  ),
                  cumulativeOtherDeduction: Number(
                    payrollDraft.cumulativeOtherDeduction || 0
                  ),
                  cumulativeTaxWithheldBefore: Number(
                    payrollDraft.cumulativeTaxWithheldBefore || 0
                  ),
                  externallyWithheldThisPeriod:
                    payrollDraft.externallyWithheldThisPeriod
                      ? Number(payrollDraft.externallyWithheldThisPeriod)
                      : null,
                  externalReference:
                    payrollDraft.externalReference.trim() || null,
                  evidenceId: null,
                  reviewNote: payrollDraft.reviewNote.trim() || null,
                })
              }
            >
              生成辅助测算
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={enabled && contractOpen} onOpenChange={setContractOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>建立合同印花税资料</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
              合同编号、金额和影像快照由系统读取真实外包合同；税目、计税依据、税率与实际税额需由持证人员核验。
            </p>
            <div>
              <Label>真实外包合同</Label>
              <Select
                value={contractDraft.contractId}
                onValueChange={value =>
                  setContractDraft(current => ({
                    ...current,
                    contractId: value,
                  }))
                }
              >
                <SelectTrigger className="mt-1">
                  <SelectValue placeholder="选择尚未登记的合同" />
                </SelectTrigger>
                <SelectContent>
                  {pendingContracts.map(contract => (
                    <SelectItem key={contract.id} value={String(contract.id)}>
                      {contract.contractNo} · {contract.counterpartyName} ·{" "}
                      {money(contract.contractAmount)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <Label>税目</Label>
                <Input
                  className="mt-1"
                  value={contractDraft.taxItem}
                  onChange={event =>
                    setContractDraft(current => ({
                      ...current,
                      taxItem: event.target.value,
                    }))
                  }
                />
              </div>
              <div>
                <Label>计税依据</Label>
                <Input
                  className="mt-1"
                  inputMode="decimal"
                  value={contractDraft.taxBaseAmount}
                  onChange={event =>
                    setContractDraft(current => ({
                      ...current,
                      taxBaseAmount: event.target.value,
                    }))
                  }
                />
              </div>
              <div>
                <Label>参考税率（小数）</Label>
                <Input
                  className="mt-1"
                  inputMode="decimal"
                  value={contractDraft.referenceTaxRate}
                  onChange={event =>
                    setContractDraft(current => ({
                      ...current,
                      referenceTaxRate: event.target.value,
                    }))
                  }
                />
              </div>
            </div>
            <div>
              <Label>专业确认税额（可选）</Label>
              <Input
                className="mt-1"
                inputMode="decimal"
                value={contractDraft.professionallyConfirmedTaxAmount}
                onChange={event =>
                  setContractDraft(current => ({
                    ...current,
                    professionallyConfirmedTaxAmount: event.target.value,
                  }))
                }
              />
            </div>
            <div>
              <Label>复核说明（可选）</Label>
              <Textarea
                className="mt-1"
                value={contractDraft.reviewNote}
                onChange={event =>
                  setContractDraft(current => ({
                    ...current,
                    reviewNote: event.target.value,
                  }))
                }
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setContractOpen(false)}>
              取消
            </Button>
            <Button
              disabled={contractSave.isPending || !contractDraft.contractId}
              onClick={() =>
                contractSave.mutate({
                  projectId,
                  contractId: Number(contractDraft.contractId),
                  taxItem: contractDraft.taxItem.trim() || null,
                  taxBaseAmount: contractDraft.taxBaseAmount
                    ? Number(contractDraft.taxBaseAmount)
                    : null,
                  referenceTaxRate: contractDraft.referenceTaxRate
                    ? Number(contractDraft.referenceTaxRate)
                    : null,
                  professionallyConfirmedTaxAmount:
                    contractDraft.professionallyConfirmedTaxAmount
                      ? Number(contractDraft.professionallyConfirmedTaxAmount)
                      : null,
                  paymentReference: null,
                  paymentEvidenceId: null,
                  reviewNote: contractDraft.reviewNote.trim() || null,
                })
              }
            >
              保存待复核资料
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={enabled && crossOpen} onOpenChange={setCrossOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>跨地区建筑服务预缴资料</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
              只登记真实项目报验、分包扣除凭证和实际预缴/完税信息；系统不自动推算预缴税额。
            </p>
            <div>
              <Label>项目登记/报验引用</Label>
              <Input
                className="mt-1"
                value={crossDraft.projectRegistrationReference}
                onChange={event =>
                  setCrossDraft(current => ({
                    ...current,
                    projectRegistrationReference: event.target.value,
                  }))
                }
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <Label>含税收入</Label>
                <Input
                  className="mt-1"
                  inputMode="decimal"
                  value={crossDraft.revenueIncludingTaxAmount}
                  onChange={event =>
                    setCrossDraft(current => ({
                      ...current,
                      revenueIncludingTaxAmount: event.target.value,
                    }))
                  }
                />
              </div>
              <div>
                <Label>分包扣除金额</Label>
                <Input
                  className="mt-1"
                  inputMode="decimal"
                  value={crossDraft.subcontractDeductionAmount}
                  onChange={event =>
                    setCrossDraft(current => ({
                      ...current,
                      subcontractDeductionAmount: event.target.value,
                    }))
                  }
                />
              </div>
              <div>
                <Label>实际预缴税额</Label>
                <Input
                  className="mt-1"
                  inputMode="decimal"
                  value={crossDraft.prepaidVatAmount}
                  onChange={event =>
                    setCrossDraft(current => ({
                      ...current,
                      prepaidVatAmount: event.target.value,
                    }))
                  }
                />
              </div>
            </div>
            <div>
              <Label>分包扣除凭证参考</Label>
              <Input
                className="mt-1"
                value={crossDraft.subcontractDeductionReference}
                onChange={event =>
                  setCrossDraft(current => ({
                    ...current,
                    subcontractDeductionReference: event.target.value,
                  }))
                }
              />
            </div>
            <div>
              <Label>说明（可选）</Label>
              <Textarea
                className="mt-1"
                value={crossDraft.reviewNote}
                onChange={event =>
                  setCrossDraft(current => ({
                    ...current,
                    reviewNote: event.target.value,
                  }))
                }
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCrossOpen(false)}>
              取消
            </Button>
            <Button
              disabled={crossSave.isPending}
              onClick={() =>
                crossSave.mutate({
                  id: workspace.data?.crossRegionLedger
                    ? Number(workspace.data.crossRegionLedger.id)
                    : undefined,
                  projectId,
                  period,
                  projectRegistrationReference:
                    crossDraft.projectRegistrationReference.trim() || null,
                  revenueIncludingTaxAmount:
                    crossDraft.revenueIncludingTaxAmount
                      ? Number(crossDraft.revenueIncludingTaxAmount)
                      : null,
                  subcontractDeductionAmount:
                    crossDraft.subcontractDeductionAmount
                      ? Number(crossDraft.subcontractDeductionAmount)
                      : null,
                  subcontractDeductionReference:
                    crossDraft.subcontractDeductionReference.trim() || null,
                  deductionEvidenceId: null,
                  prepaidVatAmount: crossDraft.prepaidVatAmount
                    ? Number(crossDraft.prepaidVatAmount)
                    : null,
                  taxPaymentReference:
                    crossDraft.taxPaymentReference.trim() || null,
                  taxPaymentEvidenceId: null,
                  reviewNote: crossDraft.reviewNote.trim() || null,
                })
              }
            >
              保存资料
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={enabled && receiptOpen && Boolean(receipt)}
        onOpenChange={setReceiptOpen}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>登记真实外部回执</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-slate-600">
            请仅填写已经取得的正式财务软件、电子税务局或完税系统回执编号；未取得回执请维持“已交接”。
          </p>
          <div>
            <Label>回执/完税参考号</Label>
            <Input
              className="mt-1"
              value={reference}
              onChange={event => setReference(event.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReceiptOpen(false)}>
              取消
            </Button>
            <Button
              disabled={!enabled || pending || !reference.trim()}
              onClick={submitReceipt}
            >
              登记回执
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
