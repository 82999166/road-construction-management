import { z } from "zod";

/**
 * 所有高频列表接口共用的服务端分页约束。
 * pageSize 只控制单次读取上限，不能替代项目权限、业务筛选或导出上限。
 */
export const serverPageInput = z.object({
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(50),
});

export type ServerPageInput = z.infer<typeof serverPageInput>;

export function pageBounds(input: ServerPageInput) {
  return {
    limit: input.pageSize,
    offset: (input.page - 1) * input.pageSize,
  };
}

export function pagedResult<T>(rows: T[], input: ServerPageInput, total: number) {
  return {
    rows,
    page: input.page,
    pageSize: input.pageSize,
    total,
    hasMore: input.page * input.pageSize < total,
  };
}

/** 保护无界批量输入；超限必须由调用方明确分批，不能静默截断。 */
export function assertBatchSize(size: number, max: number, message: string) {
  if (!Number.isInteger(size) || size < 0 || size > max) throw new Error(message);
}
