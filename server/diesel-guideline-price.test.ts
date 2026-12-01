import { describe, expect, it } from "vitest";
import {
  dieselGuidelinePriceRange,
  findEffectiveDieselGuidelinePrice,
} from "./services/dieselGuidelinePrice";

const at = (value: string) => new Date(value);

function row(
  id: number,
  fromAt: string | null,
  toAt: string | null,
  legacyFrom = "2026-12-01",
  legacyTo: string | null = null
) {
  return {
    id,
    pricePerLiter: String(id),
    effectiveFrom: at(`${legacyFrom}T00:00:00.000Z`),
    effectiveTo: legacyTo ? at(`${legacyTo}T00:00:00.000Z`) : null,
    effectiveFromAt: fromAt ? at(fromAt) : null,
    effectiveToAt: toAt ? at(toAt) : null,
    status: "active",
  };
}

describe("diesel guideline price time matching", () => {
  it("matches the price by the exact occurrence timestamp, not just the business date", () => {
    const prices = [
      row(1, "2026-12-01T00:00:00.000Z", "2026-12-01T08:00:00.000Z"),
      row(2, "2026-12-01T08:00:00.000Z", null),
    ];
    expect(findEffectiveDieselGuidelinePrice(prices, at("2026-12-01T07:59:59.999Z"))?.id).toBe(1);
    expect(findEffectiveDieselGuidelinePrice(prices, at("2026-12-01T08:00:00.000Z"))?.id).toBe(2);
  });

  it("treats the cutoff as exclusive so a new price can start at the same instant", () => {
    const prices = [
      row(10, "2026-12-01T00:00:00.000Z", "2026-12-02T00:00:00.000Z"),
      row(11, "2026-12-02T00:00:00.000Z", null, "2026-12-02"),
    ];
    expect(findEffectiveDieselGuidelinePrice(prices, at("2026-12-01T23:59:59.999Z"))?.id).toBe(10);
    expect(findEffectiveDieselGuidelinePrice(prices, at("2026-12-02T00:00:00.000Z"))?.id).toBe(11);
  });

  it("keeps legacy date-only records valid for the full Beijing business day", () => {
    const legacy = row(20, null, null, "2026-12-01", "2026-12-01");
    const range = dieselGuidelinePriceRange(legacy);
    expect(findEffectiveDieselGuidelinePrice([legacy], at("2026-12-01T15:59:59.999Z"))?.id).toBe(20);
    expect(findEffectiveDieselGuidelinePrice([legacy], at("2026-12-02T00:00:00.000Z"))).toBeNull();
    expect(range.to?.getTime()).toBe(at("2026-12-01T16:00:00.000Z").getTime());
  });

  it("ignores draft and disabled rows during business matching", () => {
    const draft = { ...row(30, "2026-12-01T00:00:00.000Z", null), status: "draft" };
    const disabled = { ...row(31, "2026-12-01T00:00:00.000Z", null), status: "disabled" };
    expect(findEffectiveDieselGuidelinePrice([draft, disabled], at("2026-12-01T04:00:00.000Z"))).toBeNull();
  });
});
