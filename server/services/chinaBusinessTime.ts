const CHINA_TIME_ZONE = "Asia/Shanghai";

const CHINA_DATE_TIME_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: CHINA_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function getParts(value: Date | string | number) {
  if (typeof value === "string") {
    const trimmed = value.trim();
    const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
    if (dateOnlyMatch) {
      const [, year, month, day] = dateOnlyMatch;
      return { year, month, day, hour: "00", minute: "00", second: "00" };
    }
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = CHINA_DATE_TIME_FORMATTER.formatToParts(date);
  return Object.fromEntries(
    parts
      .filter(part => ["year", "month", "day", "hour", "minute", "second"].includes(part.type))
      .map(part => [part.type, part.value])
  ) as { year: string; month: string; day: string; hour: string; minute: string; second: string };
}

/** 数据库存储 UTC；柴油与后台业务的日、月筛选和价格生效日一律按北京时间（Asia/Shanghai）裁切为 YYYY-MM-DD。 */
export function chinaBusinessDate(value: Date | string | number = new Date()) {
  const parts = getParts(value);
  return parts ? `${parts.year}-${parts.month}-${parts.day}` : "";
}

export function chinaBusinessMonth(value: Date | string | number = new Date()) {
  return chinaBusinessDate(value).slice(0, 7);
}

/** 服务端通知、摘要及导出统一按北京时间中文日期格式显示。 */
export function formatChinaBusinessDateCn(value: Date | string | number = new Date(), fallback = "—") {
  const parts = getParts(value);
  return parts ? `${parts.year}年${parts.month}月${parts.day}日` : fallback;
}

/** 服务端通知、摘要及导出统一按北京时间中文日期时间格式显示。 */
export function formatChinaBusinessDateTimeCn(value: Date | string | number = new Date(), fallback = "—") {
  const parts = getParts(value);
  return parts
    ? `${parts.year}年${parts.month}月${parts.day}日 ${parts.hour}:${parts.minute}:${parts.second}`
    : fallback;
}
