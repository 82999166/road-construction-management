import { describe, expect, it } from "vitest";
import { formatChinaDate, formatChinaDateTime, formatChinaMonth, formatChinaTime, toChinaDateInput, toChinaMonthInput, toDeviceDateInput, toDeviceDateTimeInput } from "./businessTime";

describe("业务时间工具", () => {
  it("将 UTC 时间戳固定转换为北京时间中文格式展示", () => {
    const source = "2026-08-27T05:47:00.000Z";
    expect(formatChinaDateTime(source)).toBe("2026年08月27日 13:47:00");
    expect(formatChinaDate(source)).toBe("2026年08月27日");
    expect(formatChinaMonth(source)).toBe("2026年08月");
    expect(formatChinaTime(source)).toBe("13:47");
    expect(toChinaDateInput(source)).toBe("2026-08-27");
    expect(toChinaMonthInput(source)).toBe("2026-08");
  });

  it("为 date 与 datetime-local 控件统一生成北京时间输入值而非 UTC 截取值", () => {
    const date = new Date("2026-08-27T16:47:00.000Z");
    expect(toDeviceDateInput(date)).toBe("2026-08-28");
    expect(toDeviceDateTimeInput(date)).toBe("2026-08-28T00:47");
  });
});
