import * as React from "react";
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

export type VehicleFinanceChartRow = {
  date: string;
  fuelLiters: number;
  fuelAmount: number;
  confirmedTransportAmount: number;
  coveredCostAmount: number;
  netIncome: number;
  distanceKm: number;
  fuelLitersPerKm: number | null;
  fuelCostPerKm: number | null;
};

export type VehicleFinanceChartSummary = {
  fuelLiters: number;
  fuelAmount: number;
  confirmedTransportAmount: number;
  coveredCostAmount: number;
  netIncome: number;
  distanceKm: number;
  fuelCostRatio: number | null;
  fuelLitersPerKm: number | null;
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

function axisDate(value: string, view: "daily" | "monthly") {
  return view === "daily" ? value.slice(5) : value.slice(2);
}

function hasAny(
  rows: VehicleFinanceChartRow[],
  pick: (row: VehicleFinanceChartRow) => number | null
) {
  return rows.some(row => {
    const value = pick(row);
    return value != null && Number.isFinite(value);
  });
}

function ChartCard({
  title,
  subtitle,
  empty,
  children,
}: {
  title: string;
  subtitle: React.ReactNode;
  empty?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="min-w-0 rounded-xl border bg-card p-3">
      <div className="mb-1">
        <h4 className="text-sm font-semibold">{title}</h4>
        <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>
      </div>
      {empty ? (
        <div className="flex h-[220px] items-center justify-center rounded-lg border border-dashed text-xs text-muted-foreground">
          所选期间暂无可绘制的真实记录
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

/**
 * 车辆设备详情费用图表：柴油（油量与油费）、油耗（登记指标）、利润（收入与成本差额）。
 * 全部取自 getVehicleAnalysis 的真实事实行，不重算历史结算，也不把经营差额表述为公司净利润。
 */
export function VehicleFinanceCharts({
  rows,
  summary,
  view,
  period,
}: {
  rows: readonly VehicleFinanceChartRow[];
  summary: VehicleFinanceChartSummary;
  view: "daily" | "monthly";
  period: string;
}) {
  const ordered = [...rows].sort((a, b) => a.date.localeCompare(b.date));
  const chartRows = ordered.map(row => ({
    ...row,
    label: axisDate(row.date, view),
    litersPer100Km:
      row.fuelLitersPerKm == null ? null : round2(row.fuelLitersPerKm * 100),
  }));
  const hasFuel = hasAny(ordered, row => row.fuelLiters) ||
    hasAny(ordered, row => row.fuelAmount);
  const hasConsumption = hasAny(ordered, row => row.fuelLitersPerKm);
  const hasProfit =
    hasAny(ordered, row => row.confirmedTransportAmount) ||
    hasAny(ordered, row => row.coveredCostAmount);
  const periodLabel = view === "daily" ? "本期" : "截至月末";
  const axisTick = { fontSize: 11 };

  return (
    <div className="space-y-3">
      <div className="grid gap-3 lg:grid-cols-3">
        <ChartCard
          title="柴油管理 · 油量与油费"
          subtitle={`${periodLabel}加油 ${formatQuantity(summary.fuelLiters)} 升 · 油费 ¥${formatAmount(summary.fuelAmount)}${
            summary.fuelCostRatio == null
              ? ""
              : ` · 占已核定运费 ${formatAmount(summary.fuelCostRatio)}%`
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
              <YAxis
                yAxisId="amount"
                tick={axisTick}
                tickFormatter={value => String(value)}
              />
              <YAxis
                yAxisId="liters"
                orientation="right"
                tick={axisTick}
                tickFormatter={value => String(value)}
              />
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
          title="油耗 · 登记指标"
          subtitle={`${periodLabel}登记里程 ${formatQuantity(summary.distanceKm)} 公里${
            summary.fuelLitersPerKm == null
              ? ""
              : ` · 登记油耗 ${formatAmount(summary.fuelLitersPerKm * 100)} L/100km`
          }`}
          empty={!hasConsumption}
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
                      item.dataKey === "litersPer100Km"
                        ? `${formatQuantity(item.value)} L/100km`
                        : `¥${formatAmount(item.value)}/km`
                    }
                  />
                }
              />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Line
                yAxisId="liters"
                type="monotone"
                dataKey="litersPer100Km"
                name="登记油耗（L/100km）"
                stroke="var(--chart-3)"
                strokeWidth={2}
                dot={{ r: 2 }}
                connectNulls={false}
              />
              <Line
                yAxisId="cost"
                type="monotone"
                dataKey="fuelCostPerKm"
                name="每公里油费（元/km）"
                stroke="var(--chart-1)"
                strokeWidth={2}
                dot={{ r: 2 }}
                connectNulls={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="利润 · 收入与成本"
          subtitle={`${periodLabel}已核定运费 ¥${formatAmount(summary.confirmedTransportAmount)} · 已覆盖成本 ¥${formatAmount(summary.coveredCostAmount)} · 经营差额 ¥${formatAmount(summary.netIncome)}`}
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
                dataKey="confirmedTransportAmount"
                name="已核定运费"
                fill="var(--chart-1)"
                radius={[4, 4, 0, 0]}
              />
              <Bar
                dataKey="coveredCostAmount"
                name="已覆盖成本"
                fill="var(--chart-4)"
                radius={[4, 4, 0, 0]}
              />
              <Line
                type="monotone"
                dataKey="netIncome"
                name="经营差额（经营参考）"
                stroke="var(--chart-2)"
                strokeWidth={2}
                dot={{ r: 2 }}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>
      <p className="text-xs leading-5 text-muted-foreground">
        {period} 图表口径：油量、油费、运费、成本均取自本期真实登记记录；油耗为加油量与运输距离的比值，不代表实际百公里耗油；经营差额 =
        已核定运费 −
        已覆盖成本，仅覆盖已登记油料、维修、保养、配件与租赁依据，工资、保险、折旧等完整成本未知，不代表公司净利润。
      </p>
    </div>
  );
}
