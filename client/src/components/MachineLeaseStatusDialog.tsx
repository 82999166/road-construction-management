import { useEffect, useState } from "react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toChinaDateInput } from "@/lib/businessTime";
import { getUserFacingErrorMessage } from "@/lib/userFacingError";

type LeaseMode = "paused" | "stopped";

export interface MachineLeaseTarget {
  id: number;
  name: string;
}

/**
 * 单台设备的租金暂停 / 停租操作弹窗。
 * 仅在设备列表的对应设备行打开；服务端仍会校验项目范围、角色、已结算期间和日期边界。
 */
export default function MachineLeaseStatusDialog({
  projectId,
  machine,
  open,
  onOpenChange,
  onSaved,
}: {
  projectId: number;
  machine: MachineLeaseTarget | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved?: () => void | Promise<void>;
}) {
  const today = toChinaDateInput();
  const [mode, setMode] = useState<LeaseMode>("paused");
  const [startsOn, setStartsOn] = useState(today);
  const [endsOn, setEndsOn] = useState("");
  const [reason, setReason] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [editingStopped, setEditingStopped] = useState<{
    id: number;
    startsOn: string;
  } | null>(null);
  const [editingPausedEnd, setEditingPausedEnd] = useState<{
    id: number;
    endsOn: string;
  } | null>(null);

  const machineId = Number(machine?.id ?? 0);
  const periods = trpc.machinery.listLeaseStatusPeriods.useQuery(
    { projectId, machineId },
    { enabled: open && Boolean(projectId) && machineId > 0, retry: false }
  );

  useEffect(() => {
    if (!open) return;
    setMode("paused");
    setStartsOn(today);
    setEndsOn("");
    setReason("");
    setFormError(null);
    setEditingStopped(null);
    setEditingPausedEnd(null);
    // 每次打开或切换设备时重置表单，避免把上一台设备的日期和原因带入。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, machineId]);

  const refreshAll = async () => {
    await Promise.all([periods.refetch(), Promise.resolve(onSaved?.())]);
  };

  const save = trpc.machinery.setLeaseStatusPeriod.useMutation({
    onSuccess: async () => {
      toast.success(mode === "paused" ? "暂停作业已登记" : "停止租金已登记");
      setEndsOn("");
      setReason("");
      setFormError(null);
      await refreshAll();
    },
    onError: error => {
      const message = getUserFacingErrorMessage(error, "租金状态保存失败");
      setFormError(message);
      toast.error(message);
    },
  });

  const updateStopped = trpc.machinery.updateStoppedLeaseStatusPeriod
    ? trpc.machinery.updateStoppedLeaseStatusPeriod.useMutation({
        onSuccess: async () => {
          toast.success("停租日期已修改");
          setEditingStopped(null);
          await refreshAll();
        },
        onError: error => {
          const message = getUserFacingErrorMessage(error, "停租日期修改失败");
          setFormError(message);
          toast.error(message);
        },
      })
    : null;

  const updatePausedEnd = trpc.machinery.updatePausedLeaseStatusPeriod
    ? trpc.machinery.updatePausedLeaseStatusPeriod.useMutation({
        onSuccess: async () => {
          toast.success("恢复计租日期已更新");
          setEditingPausedEnd(null);
          await refreshAll();
        },
        onError: error => {
          const message = getUserFacingErrorMessage(error, "恢复计租日期更新失败");
          toast.error(message);
        },
      })
    : null;

  const hasStopped = Boolean(
    periods.data?.some(row => row.status === "stopped")
  );

  function submit() {
    if (!machine) return;
    const trimmedReason = reason.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startsOn)) {
      setFormError("请选择生效日期");
      return;
    }
    if (startsOn < today) {
      setFormError("只能从今天或未来日期生效，历史月结不回写");
      return;
    }
    if (mode === "paused") {
      // 恢复计租日期可不填：留空表示暂停中，恢复作业后在记录里补录。
      if (endsOn && endsOn < startsOn) {
        setFormError("恢复计租日期不得早于开始日期");
        return;
      }
    }
    if (trimmedReason.length < 2) {
      setFormError("请填写原因（至少 2 个字）");
      return;
    }
    if (
      mode === "stopped" &&
      !window.confirm(
        "停止后从生效日起永久停止租金，且不能再次启用。确认继续？"
      )
    )
      return;
    setFormError(null);
    save.mutate({
      machineId: machine.id,
      projectId,
      status: mode,
      startsOn,
      endsOn: mode === "paused" ? endsOn || null : null,
      reason: trimmedReason,
    });
  }

  return (
    <Dialog open={open && Boolean(machine)} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] w-[calc(100vw-2rem)] max-w-md overflow-y-auto rounded-2xl [overflow-wrap:anywhere] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <DialogHeader>
          <DialogTitle>{machine?.name || "机械"} · 租金暂停 / 停租</DialogTitle>
          <DialogDescription>
            仅可从今天或未来日期生效，历史月结不回写。恢复日期可不填（表示暂停中，恢复后在下方记录里补录）；到期自动恢复计租；停止租金永久生效且不可恢复。
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {hasStopped ? (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900">
              该设备租金已停止，历史记录不可覆盖或再次启用。
            </p>
          ) : (
            <>
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={mode === "paused" ? "default" : "outline"}
                  className="h-10 min-w-0 flex-1"
                  onClick={() => {
                    setMode("paused");
                    setFormError(null);
                  }}
                >
                  暂停作业
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={mode === "stopped" ? "destructive" : "outline"}
                  className="h-10 min-w-0 flex-1"
                  onClick={() => {
                    setMode("stopped");
                    setFormError(null);
                  }}
                >
                  停止租金
                </Button>
              </div>
              <div className="flex gap-2">
                <div className="min-w-0 flex-1">
                  <Label htmlFor="lease-starts-on" className="text-xs">
                    {mode === "paused" ? "暂停开始日期" : "停止生效日期"}
                  </Label>
                  <Input
                    id="lease-starts-on"
                    type="date"
                    className="mt-1 h-11 w-full min-w-0"
                    min={today}
                    value={startsOn}
                    onChange={event => setStartsOn(event.target.value)}
                  />
                </div>
                {mode === "paused" ? (
                  <div className="min-w-0 flex-1">
                    <Label htmlFor="lease-ends-on" className="text-xs">
                      恢复计租日期（可选）
                    </Label>
                    <Input
                      id="lease-ends-on"
                      type="date"
                      className="mt-1 h-11 w-full min-w-0"
                      min={startsOn || today}
                      value={endsOn}
                      onChange={event => setEndsOn(event.target.value)}
                    />
                    {!endsOn ? (
                      <p className="mt-1 text-[0.6875rem] leading-4 text-muted-foreground">
                        留空表示暂停中，恢复作业后可在下方记录里补录日期。
                      </p>
                    ) : null}
                  </div>
                ) : (
                  <div aria-hidden="true" className="min-w-0 flex-1" />
                )}
              </div>
              <div>
                <Label htmlFor="lease-reason" className="text-xs">
                  {mode === "paused" ? "暂停原因" : "停止原因"}
                </Label>
                <Input
                  id="lease-reason"
                  className="mt-1 h-11"
                  maxLength={200}
                  placeholder={
                    mode === "paused"
                      ? "例如：设备检修、雨天停工"
                      : "例如：设备退场、合同终止"
                  }
                  value={reason}
                  onChange={event => setReason(event.target.value)}
                />
              </div>
              {formError ? (
                <p role="alert" className="text-xs text-destructive">
                  {formError}
                </p>
              ) : null}
              <Button
                type="button"
                className="h-11 w-full"
                variant={mode === "stopped" ? "destructive" : "default"}
                disabled={save.isPending}
                onClick={submit}
              >
                {save.isPending
                  ? "正在保存…"
                  : mode === "paused"
                    ? "确认暂停作业"
                    : "确认停止租金"}
              </Button>
            </>
          )}
          <div className="space-y-1.5 border-t pt-3">
            <p className="text-xs font-semibold">已登记记录</p>
            {periods.isLoading ? (
              <p className="text-xs text-muted-foreground">正在读取…</p>
            ) : periods.error ? (
              <p role="alert" className="text-xs text-destructive">
                {getUserFacingErrorMessage(periods.error, "租金记录加载失败")}
              </p>
            ) : !periods.data?.length ? (
              <p className="text-xs text-muted-foreground">
                暂无暂停或停租记录。
              </p>
            ) : (
              <div className="space-y-2">
                {periods.data.map(row => (
                  <div
                    key={row.id}
                    className="rounded-lg bg-muted px-2.5 py-2 text-xs"
                  >
                    <p className="font-medium text-foreground">
                      {row.status === "paused" ? "暂停作业" : "停止租金"}：
                      {row.startsOn} 至 {row.endsOn || "暂停中（未补录恢复日期）"}
                    </p>
                    <p className="mt-0.5 text-muted-foreground">
                      {row.reason} · {row.creatorName || "系统用户"}
                    </p>
                    {row.status === "stopped" ? (
                      editingStopped?.id === row.id ? (
                        <div className="mt-2 flex flex-wrap items-end gap-2">
                          <Input
                            type="date"
                            aria-label="新的停租生效日期"
                            className="h-9 min-w-0 flex-1"
                            value={editingStopped.startsOn}
                            onChange={event =>
                              setEditingStopped({
                                id: row.id,
                                startsOn: event.target.value,
                              })
                            }
                          />
                          <Button
                            type="button"
                            size="sm"
                            disabled={Boolean(updateStopped?.isPending)}
                            onClick={() => {
                              if (!editingStopped.startsOn) return;
                              if (
                                !window.confirm(
                                  `确认将停租日期从 ${row.startsOn} 修改为 ${editingStopped.startsOn}？已结算月份不会允许修改。`
                                )
                              )
                                return;
                              updateStopped?.mutate({
                                id: row.id,
                                machineId: machineId,
                                projectId,
                                startsOn: editingStopped.startsOn,
                              });
                            }}
                          >
                            保存
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => setEditingStopped(null)}
                          >
                            取消
                          </Button>
                        </div>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="mt-2 h-8"
                          onClick={() =>
                            setEditingStopped({
                              id: row.id,
                              startsOn: row.startsOn,
                            })
                          }
                        >
                          修改停租日期
                        </Button>
                      )
                    ) : null}
                    {row.status === "paused" ? (
                      editingPausedEnd?.id === row.id ? (
                        <div className="mt-2 flex flex-wrap items-end gap-2">
                          <Input
                            type="date"
                            aria-label="恢复计租日期"
                            className="h-9 min-w-0 flex-1"
                            min={row.startsOn}
                            value={editingPausedEnd.endsOn}
                            onChange={event =>
                              setEditingPausedEnd({
                                id: row.id,
                                endsOn: event.target.value,
                              })
                            }
                          />
                          <Button
                            type="button"
                            size="sm"
                            disabled={Boolean(updatePausedEnd?.isPending)}
                            onClick={() => {
                              if (!editingPausedEnd.endsOn) return;
                              if (editingPausedEnd.endsOn < row.startsOn) {
                                setFormError("恢复计租日期不得早于暂停开始日期");
                                return;
                              }
                              const previousEnd = row.endsOn || "暂停中";
                              if (
                                !window.confirm(
                                  `确认将恢复计租日期从 ${previousEnd} 改为 ${editingPausedEnd.endsOn}？已结算月份不会允许修改。`
                                )
                              )
                                return;
                              updatePausedEnd?.mutate({
                                id: row.id,
                                machineId: machineId,
                                projectId,
                                endsOn: editingPausedEnd.endsOn,
                              });
                            }}
                          >
                            保存
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => setEditingPausedEnd(null)}
                          >
                            取消
                          </Button>
                        </div>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="mt-2 h-8"
                          onClick={() =>
                            setEditingPausedEnd({
                              id: row.id,
                              endsOn: row.endsOn ?? today,
                            })
                          }
                        >
                          {row.endsOn ? "修改恢复日期" : "补录恢复日期"}
                        </Button>
                      )
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        <DialogFooter className="mt-2">
          <Button
            type="button"
            variant="outline"
            className="w-full sm:w-auto"
            onClick={() => onOpenChange(false)}
          >
            关闭
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
