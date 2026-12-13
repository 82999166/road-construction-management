import { describe, expect, it } from "vitest";
import { calculateTakeoffMethod, formulaSnapshot } from "@shared/measurementTakeoffCalculator";

describe("项目部常用计量方法计算器", () => {
  it("土方挖方长宽深自动计算", () => {
    expect(calculateTakeoffMethod("excavation_rectangular", { length: 20, width: 3, depth: 1.5, count: 2 })).toBe(180);
  });
  it("土方挖方平均断面积法和梯形断面法", () => {
    expect(calculateTakeoffMethod("excavation_average_section", { area1: 10, area2: 14, distance: 5, count: 1 })).toBe(60);
    expect(calculateTakeoffMethod("excavation_trapezoid_section", { length: 10, topWidth: 4, bottomWidth: 2, depth: 1.5, count: 1 })).toBe(45);
  });
  it("土方填筑压实按压实断面和分层计算", () => {
    expect(calculateTakeoffMethod("fill_compacted_section", { length: 30, width: 6, thickness: 0.3, count: 4 })).toBe(216);
    expect(calculateTakeoffMethod("fill_layer_compaction", { length: 30, width: 6, thickness: 0.25, layers: 5 })).toBe(225);
  });
  it("洒水覆盖、单位用水量和水车容量三种方法", () => {
    expect(calculateTakeoffMethod("watering_area_thickness", { area: 1000, thickness: 0.003, count: 2 })).toBe(6);
    expect(calculateTakeoffMethod("watering_unit_consumption", { baseQuantity: 500, unitWater: 0.02, count: 2 })).toBe(20);
    expect(calculateTakeoffMethod("watering_truck_capacity", { trips: 8, capacity: 12, vehicles: 1 })).toBe(96);
  });
  it.each([
    ["excavation_rectangular", { length: -1, width: 2, depth: 1, count: 1 }],
    ["excavation_rectangular", { length: Number.NaN, width: 2, depth: 1, count: 1 }],
  ] as const)("负值或非有限数不产生虚假结果", (code, params) => {
    expect(calculateTakeoffMethod(code, params)).toBeNull();
  });
  it("零参数保留为合法零结果，便于录入后继续补充尺寸", () => {
    expect(calculateTakeoffMethod("watering_truck_capacity", { trips: 1, capacity: 0, vehicles: 1 })).toBe(0);
  });
  it("公式快照按稳定顺序保存参数，不执行任意文本", () => {
    expect(formulaSnapshot("watering_truck_capacity", { capacity: 12, vehicles: 1, trips: 8 })).toContain("capacity=12, trips=8, vehicles=1");
  });
});
