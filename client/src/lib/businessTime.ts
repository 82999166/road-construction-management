export const CHINA_TIME_ZONE = "Asia/Shanghai";

type TimeValue = Date | string | number | null | undefined;

type ChinaDateTimeParts = {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
  second: string;
};

const CHINA_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: CHINA_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function isValidCalendarDay(year: number, month: number, day: number) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const candidate = new Date(0);
  candidate.setUTCFullYear(year, month - 1, day);
  return (
    candidate.getUTCFullYear() === year &&
    candidate.getUTCMonth() === month - 1 &&
    candidate.getUTCDate() === day
  );
}

function asValidDate(value: TimeValue) {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    // 无时区标识的本地日期时间字符串（如 datetime-local 或 MySQL DATETIME）统一按北京时间 +08:00 解析
    const localDateTimeMatch =
      /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(\.\d+)?)?$/.exec(trimmed);
    if (localDateTimeMatch) {
      const [, y, m, d, hh, mm, ss = "00", ms = ""] = localDateTimeMatch;
      if (!isValidCalendarDay(Number(y), Number(m), Number(d))) return null;
      const parsed = new Date(`${y}-${m}-${d}T${hh}:${mm}:${ss}${ms}+08:00`);
      return Number.isNaN(parsed.getTime()) ? null : parsed;
    }
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function chinaParts(value: TimeValue): ChinaDateTimeParts | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    // 纯自然日期字符串直接按北京自然日提取，不做设备时区二次偏移
    const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
    if (dateOnlyMatch) {
      const [, year, month, day] = dateOnlyMatch;
      if (!isValidCalendarDay(Number(year), Number(month), Number(day))) return null;
      return { year, month, day, hour: "00", minute: "00", second: "00" };
    }
    const cnDateMatch = /^(\d{4})年(\d{1,2})月(\d{1,2})日(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(
      trimmed
    );
    if (cnDateMatch) {
      const [, year, m, d, hh = "00", mm = "00", ss = "00"] = cnDateMatch;
      const month = m.padStart(2, "0");
      const day = d.padStart(2, "0");
      if (!isValidCalendarDay(Number(year), Number(month), Number(day))) return null;
      return {
        year,
        month,
        day,
        hour: hh.padStart(2, "0"),
        minute: mm,
        second: ss,
      };
    }
  }
  const date = asValidDate(value);
  if (!date) return null;
  const parts = CHINA_FORMATTER.formatToParts(date);
  return Object.fromEntries(
    parts
      .filter(part => ["year", "month", "day", "hour", "minute", "second"].includes(part.type))
      .map(part => [part.type, part.value])
  ) as ChinaDateTimeParts;
}

/** 业务明细、导出与打印统一按北京时间（Asia/Shanghai）中文日期时间格式显示；存储值始终保持原始 UTC 时间戳。 */
export function formatChinaDateTime(value: TimeValue, fallback = "—") {
  const parts = chinaParts(value);
  if (!parts) return fallback;
  return `${parts.year}年${parts.month}月${parts.day}日 ${parts.hour}:${parts.minute}:${parts.second}`;
}

/** 业务日期统一按北京时间（Asia/Shanghai）中文年月日格式显示。 */
export function formatChinaDate(value: TimeValue, fallback = "—") {
  const parts = chinaParts(value);
  if (!parts) return fallback;
  return `${parts.year}年${parts.month}月${parts.day}日`;
}

/** 业务月份统一按北京时间（Asia/Shanghai）中文年月格式显示。 */
export function formatChinaMonth(value: TimeValue, fallback = "—") {
  if (typeof value === "string") {
    const monthMatch = /^(\d{4})-(\d{2})$/.exec(value.trim());
    if (monthMatch) {
      const year = Number(monthMatch[1]);
      const month = Number(monthMatch[2]);
      if (year >= 1 && month >= 1 && month <= 12) {
        return `${monthMatch[1]}年${monthMatch[2]}月`;
      }
      return fallback;
    }
  }
  const parts = chinaParts(value);
  if (!parts) return fallback;
  return `${parts.year}年${parts.month}月`;
}

/** 仅展示时分的业务时间也固定为北京时间，避免移动设备时区改变导致考勤、现场回执出现偏差。 */
export function formatChinaTime(value: TimeValue, fallback = "—") {
  const parts = chinaParts(value);
  if (!parts) return fallback;
  return `${parts.hour}:${parts.minute}`;
}

/** 供 `<input type="date">` 与机器筛选比较使用的北京时间 ISO 自然日期（YYYY-MM-DD）。 */
export function toChinaDateInput(value: TimeValue = new Date()) {
  const parts = chinaParts(value);
  return parts ? `${parts.year}-${parts.month}-${parts.day}` : "";
}

/** 供 `<input type="month">` 使用的北京时间月份（YYYY-MM）。 */
export function toChinaMonthInput(value: TimeValue = new Date()) {
  const parts = chinaParts(value);
  return parts ? `${parts.year}-${parts.month}` : "";
}

/** 供 `<input type="datetime-local">` 使用的北京时间日期时间（YYYY-MM-DDTHH:mm）。 */
export function toChinaDateTimeInput(value: TimeValue = new Date()) {
  const parts = chinaParts(value);
  return parts ? `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}` : "";
}

/** datetime-local 统一生成北京时间（Asia/Shanghai）输入值，不随客户端设备本地时区漂移。 */
export function toDeviceDateTimeInput(value: TimeValue = new Date()) {
  return toChinaDateTimeInput(value);
}

export function toDeviceDateInput(value: TimeValue = new Date()) {
  return toChinaDateInput(value);
}
