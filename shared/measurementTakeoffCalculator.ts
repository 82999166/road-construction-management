export type TakeoffMethodCode =
  | "excavation_rectangular"
  | "excavation_average_section"
  | "excavation_trapezoid_section"
  | "fill_compacted_section"
  | "fill_layer_compaction"
  | "watering_area_thickness"
  | "watering_unit_consumption"
  | "watering_truck_capacity";

export type FormulaParams = Record<string, number>;

export type TakeoffMethodDefinition = {
  code: TakeoffMethodCode;
  category: "excavation" | "fill" | "watering";
  label: string;
  unit: "m3";
  standardBasis: string;
  formula: string;
  fields: Array<{ key: string; label: string; unit: string; defaultValue?: number }>;
};

/**
 * 常用现场计量方法目录。
 * 这里表达的是可配置的常用计量口径，不替代合同、设计图纸、监理/业主确认的专用规则。
 */
export const TAKEOFF_METHODS: readonly TakeoffMethodDefinition[] = [
  {
    code: "excavation_rectangular",
    category: "excavation",
    label: "土方挖方：长×宽×平均深度",
    unit: "m3",
    standardBasis: "公路/铁路路基土石方现场常用断面尺寸法；挖方通常按天然密实体积计量，最终以合同清单和实测断面为准。",
    formula: "长 × 宽 × 平均深度 × 数量",
    fields: [
      { key: "length", label: "长度", unit: "米" },
      { key: "width", label: "平均宽度", unit: "米" },
      { key: "depth", label: "平均深度", unit: "米" },
      { key: "count", label: "数量 / 段数", unit: "段", defaultValue: 1 },
    ],
  },
  {
    code: "excavation_average_section",
    category: "excavation",
    label: "土方挖方：平均断面积法",
    unit: "m3",
    standardBasis: "相邻断面间工程量常用平均断面积乘断面间距；断面数据应来自设计或现场复测。",
    formula: "(前断面积 + 后断面积) ÷ 2 × 断面间距 × 数量",
    fields: [
      { key: "area1", label: "前断面积", unit: "平方米" },
      { key: "area2", label: "后断面积", unit: "平方米" },
      { key: "distance", label: "断面间距", unit: "米" },
      { key: "count", label: "数量 / 组数", unit: "组", defaultValue: 1 },
    ],
  },
  {
    code: "excavation_trapezoid_section",
    category: "excavation",
    label: "土方挖方：梯形断面法",
    unit: "m3",
    standardBasis: "沟槽、路堑等可用梯形断面估算；边坡、台阶及超挖是否计量以图纸和合同约定为准。",
    formula: "长度 × (上口宽 + 下口宽) ÷ 2 × 平均深度 × 数量",
    fields: [
      { key: "length", label: "长度", unit: "米" },
      { key: "topWidth", label: "上口宽", unit: "米" },
      { key: "bottomWidth", label: "下口宽", unit: "米" },
      { key: "depth", label: "平均深度", unit: "米" },
      { key: "count", label: "数量 / 段数", unit: "段", defaultValue: 1 },
    ],
  },
  {
    code: "fill_compacted_section",
    category: "fill",
    label: "土方填筑压实：压实断面体积",
    unit: "m3",
    standardBasis: "路基填方通常按压实后的设计断面体积计量；松铺系数、沉降和超填不得自行计入，除非合同明确。",
    formula: "压实后长度 × 压实后平均宽度 × 压实后平均厚度 × 数量",
    fields: [
      { key: "length", label: "压实后长度", unit: "米" },
      { key: "width", label: "压实后平均宽度", unit: "米" },
      { key: "thickness", label: "压实后平均厚度", unit: "米" },
      { key: "count", label: "数量 / 层数", unit: "层", defaultValue: 1 },
    ],
  },
  {
    code: "fill_layer_compaction",
    category: "fill",
    label: "土方填筑压实：分层填筑体积",
    unit: "m3",
    standardBasis: "按各压实层实测长度、宽度和厚度汇总；每层压实度应满足设计/规范要求并留存检测依据。",
    formula: "层长 × 层宽 × 单层压实厚度 × 层数",
    fields: [
      { key: "length", label: "层长", unit: "米" },
      { key: "width", label: "层宽", unit: "米" },
      { key: "thickness", label: "单层压实厚度", unit: "米" },
      { key: "layers", label: "压实层数", unit: "层" },
    ],
  },
  {
    code: "watering_area_thickness",
    category: "watering",
    label: "洒水：面积×洒水厚度",
    unit: "m3",
    standardBasis: "按洒水覆盖面积和折算水层厚度计算的现场常用方法；实际计量以合同约定的洒水工作内容和现场签认口径为准。",
    formula: "洒水面积 × 折算洒水厚度 × 次数",
    fields: [
      { key: "area", label: "洒水面积", unit: "平方米" },
      { key: "thickness", label: "折算洒水厚度", unit: "米" },
      { key: "count", label: "洒水次数", unit: "次", defaultValue: 1 },
    ],
  },
  {
    code: "watering_unit_consumption",
    category: "watering",
    label: "洒水：工程量×单位用水量",
    unit: "m3",
    standardBasis: "按已确认的作业工程量和单位用水量折算；单位用水量必须有施工方案、签认单或合同依据。",
    formula: "作业工程量 × 单位用水量 × 次数",
    fields: [
      { key: "baseQuantity", label: "作业工程量", unit: "计量单位" },
      { key: "unitWater", label: "单位用水量", unit: "方 / 单位" },
      { key: "count", label: "次数", unit: "次", defaultValue: 1 },
    ],
  },
  {
    code: "watering_truck_capacity",
    category: "watering",
    label: "洒水：水车次数×单次容量",
    unit: "m3",
    standardBasis: "按水车实际有效装水次数和经核验的单次容量计算；车辆台账、过磅或现场签认资料应作为辅助证据。",
    formula: "水车次数 × 单次有效容量 × 水车数量",
    fields: [
      { key: "trips", label: "水车次数", unit: "次" },
      { key: "capacity", label: "单次有效容量", unit: "方" },
      { key: "vehicles", label: "水车数量", unit: "辆", defaultValue: 1 },
    ],
  },
] as const;

export function getTakeoffMethod(code: unknown): TakeoffMethodDefinition | null {
  return TAKEOFF_METHODS.find(method => method.code === code) ?? null;
}

function positive(params: FormulaParams, key: string): number | null {
  const value = params[key];
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function product(params: FormulaParams, keys: string[]): number | null {
  const values = keys.map(key => positive(params, key));
  return values.every(value => value !== null) ? values.reduce((a, b) => a * (b as number), 1) : null;
}

export function calculateTakeoffMethod(code: TakeoffMethodCode, params: FormulaParams): number | null {
  let result: number | null;
  switch (code) {
    case "excavation_rectangular": result = product(params, ["length", "width", "depth", "count"]); break;
    case "excavation_average_section": {
      const a = positive(params, "area1"), b = positive(params, "area2"), d = positive(params, "distance"), c = positive(params, "count");
      result = a === null || b === null || d === null || c === null ? null : ((a + b) / 2) * d * c;
      break;
    }
    case "excavation_trapezoid_section": {
      const l = positive(params, "length"), top = positive(params, "topWidth"), bottom = positive(params, "bottomWidth"), d = positive(params, "depth"), c = positive(params, "count");
      result = l === null || top === null || bottom === null || d === null || c === null ? null : l * ((top + bottom) / 2) * d * c;
      break;
    }
    case "fill_compacted_section": result = product(params, ["length", "width", "thickness", "count"]); break;
    case "fill_layer_compaction": result = product(params, ["length", "width", "thickness", "layers"]); break;
    case "watering_area_thickness": result = product(params, ["area", "thickness", "count"]); break;
    case "watering_unit_consumption": result = product(params, ["baseQuantity", "unitWater", "count"]); break;
    case "watering_truck_capacity": result = product(params, ["trips", "capacity", "vehicles"]); break;
    default: result = null;
  }
  return result !== null && Number.isFinite(result) ? Math.round((result + Number.EPSILON) * 1_000_000) / 1_000_000 : null;
}

export function formulaSnapshot(code: TakeoffMethodCode, params: FormulaParams): string {
  const method = getTakeoffMethod(code);
  if (!method) return "";
  const values = Object.entries(params).sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => `${key}=${value}`).join(", ");
  return `${method.formula}；参数：${values}`;
}
