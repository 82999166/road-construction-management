import { chinaBusinessDate } from "./chinaBusinessTime";

type GuidelinePriceRow = {
  id: number;
  pricePerLiter: string | number;
  effectiveFrom: Date | string;
  effectiveTo: Date | string | null;
  effectiveFromAt?: Date | string | null;
  effectiveToAt?: Date | string | null;
  status: string;
};

function asDate(value: Date | string | null | undefined) {
  if (value === null || value === undefined || value === "") return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function chinaDayStart(day: string) {
  return new Date(`${day}T00:00:00+08:00`);
}

/**
 * 指导价区间统一为 [effectiveFromAt, effectiveToAt)。
 * 老数据只有自然日字段时，按北京时间该日 00:00:00 至次日 00:00:00 兼容。
 */
export function dieselGuidelinePriceRange(row: GuidelinePriceRow) {
  const legacyFrom = chinaDayStart(chinaBusinessDate(row.effectiveFrom));
  const legacyTo = row.effectiveTo
    ? new Date(chinaDayStart(chinaBusinessDate(row.effectiveTo)).getTime() + 24 * 60 * 60_000)
    : null;
  const from = asDate(row.effectiveFromAt) ?? legacyFrom;
  const to = asDate(row.effectiveToAt) ?? legacyTo;
  return { from, to };
}

export function findEffectiveDieselGuidelinePrice<T extends GuidelinePriceRow>(
  rows: T[],
  occurredAt: Date
) {
  return rows
    .filter(row => row.status === "active")
    .filter(row => {
      const range = dieselGuidelinePriceRange(row);
      return range.from <= occurredAt && (!range.to || occurredAt < range.to);
    })
    .sort((a, b) => dieselGuidelinePriceRange(b).from.getTime() - dieselGuidelinePriceRange(a).from.getTime())[0] ?? null;
}

export function dieselGuidelinePriceOutput(row: GuidelinePriceRow) {
  const range = dieselGuidelinePriceRange(row);
  return {
    id: row.id,
    pricePerLiter: Number(row.pricePerLiter),
    effectiveFrom: chinaBusinessDate(row.effectiveFrom),
    effectiveTo: row.effectiveTo ? chinaBusinessDate(row.effectiveTo) : null,
    effectiveFromAt: range.from.toISOString(),
    effectiveToAt: range.to?.toISOString() ?? null,
  };
}
