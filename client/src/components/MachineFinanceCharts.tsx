import * as React from "react";
import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatAmount, formatQuantity } from "@shared/numberFormat";

export type MachineFinanceDailyRow = {
  date: string;
  fuelLiters: number;
  fuelAmount: number;
  workHours: number;
  outputAmount: number;
  totalExpense: number;
  netIncome: number;
};

export type MachineFinanceMonthlyRow = {
  period: string;
  fuelLiters: number;
  fuelAmount: number;
  totalOutput: number;
  driverTotalWage: number;
  repairAmount: number;
  netIncome: number;
};

type ChartRow = {
  label: string;
  fuelLiters: number;
  fuelAmount: number;
  outputAmount: number;
  totalExpense: number;
  netIncome: number;
  workHours: number;
};

type TooltipItem = {
  name?: string | number;
  value?: number | string | null;
  color?: string;
  dataKey?: string | number;
};

type TooltipProps = {
  active?: boolean;
  payload?: TooltipItem[];
  label?: string | number;
  format: (item: TooltipItem) => string;
};

/** 图表提示框统一按指标类型格式化，避免金额与实物量混用小数位。 */
function FinanceTooltip({ active, payload, label, format }: TooltipProps) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border bg-background px-2.5 py-1.5 text-xs shadow-xl">
      <p className="font-medium">{label}</p>
      <div className="mt-1 space-y-0.5">
        {payload.map((item, index) => (
          <div
            key={`${item.dataKey ?? index}`}
            className="flex items-center justify-between gap-3"
          >
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <span
                className="inline-block h-2 w-2 shrink-0 rounded-[2px]"
                style={{ backgroundColor: item.color }}
              />
              {item.name}
            </span>
            <span className="font-mono font-medium tabular-nums">
              {format(item)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

const round2 = (value: number) => Math.round(value * 100) / 100;

/** 图表依赖 ResizeObserver 监听容器宽度；无该能力的测试环境降级为占位，避免渲染崩溃。 */
const CAN_RENDER_CHART = typeof ResizeObserver !== "undefined";

function ChartCard({
  title,
  subtitle,
  empty,
  emptyText,
  children,
}: {
  title: string;
  subtitle: React.ReactNode;
  empty?: boolean;
  emptyText?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-w-0 rounded-xl border bg-card p-3">
      <div className="mb-1">
        <h4 className="text-sm font-semibold">{title}</h4>
        <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>
      </div>
      {empty ? (
        <div className="flex h-[220px] items-center justify-center rounded-xl border border-dashed px-3 text-center text-xs text-muted-foreground">
          {emptyText ?? "所选期间暂无可绘制的真实记录"}
        </div>
      ) : (
        <div className="h-[240px] w-full">
          {CAN_RENDER_CHART ? (
            children
          ) : (
            <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
              当前环境不支持图表渲染
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function sum(rows: ChartRow[], pick: (row: ChartRow) => number) {
  return round2(rows.reduce((total, row) => total + pick(row), 0));
}

/**
 * 机械管理设备详情图表：柴油（油量与油费）、油耗（每工作小时）、利润（产值与日费用差额）。
 * 日数据取自本期日费用与作业凭证；月数据取自历史月结快照，不重算已入账金额。
 */
export function MachineFinanceCharts({
  daily,
  monthly,
  period,
}: {
  daily: readonly MachineFinanceDailyRow[];
  monthly: readonly MachineFinanceMonthlyRow[];
  period: string;
}) {
  const [view, setView] = useState<"daily" | "monthly">("daily");
  const dailyRows: ChartRow[] = [...daily]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(row => ({
      label: row.date.slice(5),
      fuelLiters: row.fuelLiters,
      fuelAmount: row.fuelAmount,
      outputAmount: row.outputAmount,
      totalExpense: row.totalExpense,
      netIncome: row.netIncome,
      workHours: row.workHours,
    }));
  const monthlyRows: ChartRow[] = [...monthly]
    .sort((a, b) => a.period.localeCompare(b.period))
    .map(row => ({
      label: row.period.slice(2),
      fuelLiters: row.fuelLiters,
      fuelAmount: row.fuelAmount,
      outputAmount: row.totalOutput,
      totalExpense: round2(row.totalOutput - row.netIncome),
      netIncome: row.netIncome,
      workHours: 0,
    }));
  const rows = view === "daily" ? dailyRows : monthlyRows;
  const periodLabel = view === "daily" ? "本期" : "历史各月";
  const totalFuelLiters = sum(rows, row => row.fuelLiters);
  const totalFuelAmount = sum(rows, row => row.fuelAmount);
  const totalOutput = sum(rows, row => row.outputAmount);
  const totalExpense = sum(rows, row => row.totalExpense);
  const totalNetIncome = sum(rows, row => row.netIncome);
  const totalWorkHours = sum(rows, row => row.workHours);
  const litersPerHour =
    totalWorkHours > 0 ? round2(totalFuelLiters / totalWorkHours) : null;
  const fuelCostPerHour =
    totalWorkHours > 0 ? round2(totalFuelAmount / totalWorkHours) : null;
  const fuelCostRatio =
    totalOutput > 0 ? round2((totalFuelAmount / totalOutput) * 100) : null;
  const chartRows = rows.map(row => ({
    ...row,
    litersPerHour:
      row.workHours > 0 ? round2(row.fuelLiters / row.workHours) : null,
    fuelCostPerHour:
      row.workHours > 0 ? round2(row.fuelAmount / row.workHours) : null,
  }));
  const hasFuel = rows.some(row => row.fuelLiters !== 0 || row.fuelAmount !== 0);
  const hasConsumption =
    view === "daily" &&
    rows.some(
      row =>
        row.workHours > 0 &&
        Number.isFinite(row.fuelLiters / row.workHours)
    );
  const hasProfit = rows.some(
    row => row.outputAmount !== 0 || row.totalExpense !== 0
  );
  const axisTick = { fontSize: 11 };
  const noConsumptionText =
    view === "monthly"
      ? "历史月结未记录作业工时，切换“本期每日”可查看单位油耗"
      : "本期未登记作业工时，暂无法计算单位油耗";

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          单机油耗与利润图表 · {period}
        </p>
        <div className="inline-flex rounded-lg border p-0.5 text-xs">
          {(
            [
              ["daily", "本期每日"],
              ["monthly", "历史各月"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={view === value}
              onClick={() => setView(value)}
              className={`rounded-md px-2.5 py-1 transition ${
                view === value
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-muted"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="grid gap-3 lg:grid-cols-3">
        <ChartCard
          title="柴油管理 · 油量与油费"
          subtitle={`${periodLabel}加油 ${formatQuantity(totalFuelLiters)} 升 · 油费 ¥${formatAmount(totalFuelAmount)}${
            fuelCostRatio == null ? "" : ` · 占产值 ${formatAmount(fuelCostRatio)}%`
          }`}
          empty={!hasFuel}
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={chartRows}
              margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
              <XAxis dataKey="label" tick={axisTick} />
              <YAxis yAxisId="amount" tick={axisTick} />
              <YAxis yAxisId="liters" orientation="right" tick={axisTick} />
              <Tooltip
                content={
                  <FinanceTooltip
                    format={item =>
                      item.dataKey === "fuelLiters"
                        ? `${formatQuantity(item.value)} 升`
                        : `¥${formatAmount(item.value)}`
                    }
                  />
                }
              />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar
                yAxisId="amount"
                dataKey="fuelAmount"
                name="油费（元）"
                fill="var(--chart-1)"
                radius={[4, 4, 0, 0]}
              />
              <Bar
                yAxisId="liters"
                dataKey="fuelLiters"
                name="加油量（升）"
                fill="var(--chart-3)"
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="油耗 · 每工作小时"
          subtitle={
            litersPerHour == null
              ? `${periodLabel}作业工时 0 小时`
              : `${periodLabel}作业工时 ${formatQuantity(totalWorkHours)} 小时 · 单位油耗 ${formatQuantity(litersPerHour)} L/h · 油费 ${formatAmount(fuelCostPerHour)} 元/h`
          }
          empty={!hasConsumption}
          emptyText={noConsumptionText}
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={chartRows}
              margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
              <XAxis dataKey="label" tick={axisTick} />
              <YAxis yAxisId="liters" tick={axisTick} />
              <YAxis yAxisId="cost" orientation="right" tick={axisTick} />
              <Tooltip
                content={
                  <FinanceTooltip
                    format={item =>
                      item.dataKey === "litersPerHour"
                        ? `${formatQuantity(item.value)} L/h`
                        : `¥${formatAmount(item.value)}/h`
                    }
                  />
                }
              />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Line
                yAxisId="liters"
                type="monotone"
                dataKey="litersPerHour"
                name="单位油耗（L/h）"
                stroke="var(--chart-3)"
                strokeWidth={2}
                dot={{ r: 2 }}
                connectNulls={false}
              />
              <Line
                yAxisId="cost"
                type="monotone"
                dataKey="fuelCostPerHour"
                name="每工作小时油费（元/h）"
                stroke="var(--chart-1)"
                strokeWidth={2}
                dot={{ r: 2 }}
                connectNulls={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="利润 · 产值与费用"
          subtitle={`${periodLabel}产值 ¥${formatAmount(totalOutput)} · 总费用 ¥${formatAmount(totalExpense)} · 净差额 ¥${formatAmount(totalNetIncome)}`}
          empty={!hasProfit}
        >
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={chartRows}
              margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
              <XAxis dataKey="label" tick={axisTick} />
              <YAxis tick={axisTick} />
              <Tooltip
                content={
                  <FinanceTooltip
                    format={item => `¥${formatAmount(item.value)}`}
                  />
                }
              />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar
                dataKey="outputAmount"
                name="产值"
                fill="var(--chart-1)"
                radius={[4, 4, 0, 0]}
              />
              <Bar
                dataKey="totalExpense"
                name="总费用"
                fill="var(--chart-4)"
                radius={[4, 4, 0, 0]}
              />
              <Line
                type="monotone"
                dataKey="netIncome"
                name="净差额（经营参考）"
                stroke="var(--chart-2)"
                strokeWidth={2}
                dot={{ r: 2 }}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>
      <p className="text-xs leading-5 text-muted-foreground">
        {period}{" "}
        图表口径：油量与油费来自柴油领用台账及已登记油料；单位油耗为加油量 ÷
        作业工时，仅反映登记指标；净差额 = 产值 −
        总费用（司机工资、维修、保养、配件、油费及其他日费用），未含租金与未登记成本，不代表公司净利润；历史各月取自已入账月结快照，不重算。
      </p>
    </div>
  );
}
