import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

const { forbiddenRealConnection } = vi.hoisted(() => ({ forbiddenRealConnection: vi.fn(async () => { throw new Error("REAL_DATABASE_CONNECTION_FORBIDDEN_IN_OFFLINE_TEST"); }) }));
vi.mock("mysql2/promise", () => ({ default: { createConnection: forbiddenRealConnection } }));
import { TAKEOFF_MATERIAL_COST_MIGRATION, TAKEOFF_MATERIAL_COST_COLUMNS, TAKEOFF_MATERIAL_COST_TABLE, splitTakeoffMaterialCostMigrationStatements, validateTakeoffMaterialCostMigration, applyTakeoffMaterialCostMigration, runTakeoffMaterialCostMigration, parseTakeoffMaterialCostMigrationArguments } from "../scripts/apply-takeoff-material-cost-migration.mjs";

type Row = Record<string, any>;
const approved = { file: "0106_takeoff_material_cost.sql", sha256: "c18485b1308bbbd7b0a653c59bcd3f90846ff7fcc8230bbe0d79995aff39f0dd" };
const table = "measurement_takeoff_records";
const databaseName = "offline_metadata_simulation_only";
const fields = ["materialCostSource", "materialCost"];
const types = ["enum('self_purchase','project_supplied')", "decimal(16,2)"];
const dataTypes = ["enum", "decimal"];
const source = { file: approved.file, expectedSha: approved.sha256, bytes: readFileSync(new URL(`../drizzle/${approved.file}`, import.meta.url)) };
const statements = [
  "ALTER TABLE `measurement_takeoff_records` ADD COLUMN `materialCostSource` enum('self_purchase','project_supplied') NULL;",
  "ALTER TABLE `measurement_takeoff_records` ADD COLUMN `materialCost` decimal(16,2) NULL;",
];
const CONTEXT = "SELECT DATABASE() AS databaseName, VERSION() AS serverVersion";
const LOCK = "SELECT GET_LOCK(?, 30) AS acquired";
const RELEASE = "SELECT RELEASE_LOCK(?) AS released";
const TABLE = "SELECT * FROM information_schema.tables WHERE table_schema=? AND table_name=?";
const COLUMNS = "SELECT * FROM information_schema.columns WHERE table_schema=? AND table_name=? AND column_name IN (?,?) ORDER BY ordinal_position";
const lockName = "yx_measurement_takeoff_material_cost_0106";
const scope = () => ({ TABLE_SCHEMA: databaseName, TABLE_NAME: table });
const column = (i: number): Row => ({ ...scope(), COLUMN_NAME: fields[i], COLUMN_TYPE: types[i], DATA_TYPE: dataTypes[i], IS_NULLABLE: "YES", COLUMN_DEFAULT: null, EXTRA: "", GENERATION_EXPRESSION: "", ORDINAL_POSITION: 90 + i });

type Options = { present?: number[]; lock?: unknown; release?: unknown; version?: string; failAt?: number; duplicateAt?: number; duplicateNoColumn?: boolean; afterDdl?: (columns: Row[], count: number) => void };
function fakeDb(options: Options = {}) {
  const tableRows = [{ ...scope(), TABLE_TYPE: "BASE TABLE", ENGINE: "InnoDB" }];
  const columns = (options.present ?? []).map(column);
  let ddlCount = 0;
  const query = vi.fn(async (sql: string, params?: unknown[]) => {
    if (sql === CONTEXT) return [[{ databaseName, serverVersion: options.version ?? "8.4.10" }]];
    if (sql === LOCK) { expect(params).toEqual([lockName]); return [[{ acquired: Object.hasOwn(options, "lock") ? options.lock : 1 }]]; }
    if (sql === RELEASE) { expect(params).toEqual([lockName]); return [[{ released: Object.hasOwn(options, "release") ? options.release : 1 }]]; }
    if (sql === TABLE) { expect(params).toEqual([databaseName, table]); return [structuredClone(tableRows)]; }
    if (sql === COLUMNS) {
      expect(params).toEqual([databaseName, table, ...fields]);
      return [structuredClone(columns.sort((a, b) => a.ORDINAL_POSITION - b.ORDINAL_POSITION))];
    }
    const index = statements.indexOf(sql);
    if (index >= 0) {
      ddlCount++;
      if (ddlCount === options.failAt) throw Object.assign(new Error("SIMULATED_DDL_FAILURE"), { code: "ER_LOCK_WAIT_TIMEOUT" });
      const duplicate = ddlCount === options.duplicateAt;
      if (!duplicate || !options.duplicateNoColumn) columns.push(column(index));
      options.afterDdl?.(columns, ddlCount);
      if (duplicate) throw Object.assign(new Error("SIMULATED_DUPLICATE"), { code: "ER_DUP_FIELDNAME" });
      return [[]];
    }
    throw new Error(`UNEXPECTED_SQL:${sql}`);
  });
  return { query, columns, end: vi.fn(async () => undefined) };
}
const ddlCalls = (db: ReturnType<typeof fakeDb>) => db.query.mock.calls.filter(([sql]) => statements.includes(sql as string));

describe("0106收方材料费用受控迁移：离线严格契约测试", () => {
  it("固定文件、SHA、字段和两条SQL完全一致", () => {
    expect(TAKEOFF_MATERIAL_COST_MIGRATION).toEqual(approved);
    expect(TAKEOFF_MATERIAL_COST_TABLE).toBe(table);
    expect(TAKEOFF_MATERIAL_COST_COLUMNS).toEqual(fields.map((name, i) => ({ name, columnType: types[i], dataType: dataTypes[i] })));
    expect(createHash("sha256").update(source.bytes).digest("hex")).toBe(approved.sha256);
    expect(splitTakeoffMaterialCostMigrationStatements(source.bytes)).toEqual(statements);
    expect(validateTakeoffMaterialCostMigration(source)).toEqual(approved);
  });
  it.each(["DROP TABLE users;", "ALTER TABLE `measurement_takeoff_records` ADD `other` text;", source.bytes.toString().replace("NULL;", "DEFAULT 0;")])("篡改SQL或自行摘要仍拒绝且不连接：%s", (sql) => {
    const bytes = Buffer.from(typeof sql === "string" && sql.startsWith("DROP") || typeof sql === "string" && sql.startsWith("ALTER") ? sql : String(sql));
    expect(() => validateTakeoffMaterialCostMigration({ ...source, bytes, expectedSha: createHash("sha256").update(bytes).digest("hex") })).toThrow("MIGRATION_SHA_MISMATCH");
    expect(forbiddenRealConnection).not.toHaveBeenCalled();
  });
  it("首次两列DDL、重复运行0DDL，且只使用白名单查询", async () => {
    const db = fakeDb();
    expect(await applyTakeoffMaterialCostMigration(db, source)).toMatchObject({ ok: true, appliedStatements: 2, skippedStatements: 0, newColumnCount: 2, businessDataWritten: false });
    expect(await applyTakeoffMaterialCostMigration(db, source)).toMatchObject({ appliedStatements: 0, skippedStatements: 2 });
    expect(ddlCalls(db).map(([sql]) => sql)).toEqual(statements);
    expect(db.query.mock.calls.filter(([sql]) => sql === RELEASE)).toHaveLength(2);
    for (const [sql] of db.query.mock.calls) expect([CONTEXT, LOCK, RELEASE, TABLE, COLUMNS, ...statements]).toContain(sql);
  });
  it.each([{ present: [0] }, { present: [1] }, { present: [0, 1] }])("部分已有正确字段只补缺列：$present", async ({ present }) => {
    const db = fakeDb({ present });
    expect(await applyTakeoffMaterialCostMigration(db, source)).toMatchObject({ appliedStatements: 2 - present.length, skippedStatements: present.length });
    expect(ddlCalls(db).map(([sql]) => sql)).toEqual(statements.filter((_, i) => !present.includes(i)));
  });
  it("已有字段形状错误时零DDL拒绝", async () => {
    const db = fakeDb({ present: [0] }); db.columns[0].COLUMN_TYPE = "varchar(32)";
    await expect(applyTakeoffMaterialCostMigration(db, source)).rejects.toThrow("EXISTING_COLUMN_SHAPE_MISMATCH");
    expect(ddlCalls(db)).toHaveLength(0);
  });
  it.each([1, 2])("DDL第%d条失败明确标记隐式提交，重试可补齐", async failAt => {
    const db = fakeDb({ failAt });
    await expect(applyTakeoffMaterialCostMigration(db, source)).rejects.toThrow("MIGRATION_DDL_FAILED_IMPLICIT_COMMIT_PARTIAL_COMPLETION_POSSIBLE");
    expect(await applyTakeoffMaterialCostMigration(db, source)).toMatchObject({ ok: true, appliedStatements: 2 - (failAt - 1), skippedStatements: failAt - 1 });
  });
  it("命名锁失败不执行DDL，verify-only缺列不执行DDL", async () => {
    const busy = fakeDb({ lock: 0 });
    await expect(applyTakeoffMaterialCostMigration(busy, source)).rejects.toThrow("MIGRATION_BUSY"); expect(ddlCalls(busy)).toHaveLength(0);
    const verify = fakeDb({ present: [0] });
    await expect(applyTakeoffMaterialCostMigration(verify, source, { verifyOnly: true })).rejects.toThrow("VERIFY_ONLY_MISSING_COLUMNS"); expect(ddlCalls(verify)).toHaveLength(0);
  });
  it("完整结构verify-only和TiDB verify-only只读通过且不取锁", async () => {
    const mysql = fakeDb({ present: [0, 1] }); expect(await applyTakeoffMaterialCostMigration(mysql, source, { verifyOnly: true })).toMatchObject({ verifyOnly: true, appliedStatements: 0, skippedStatements: 2, lockUsed: true });
    const tidb = fakeDb({ present: [0, 1], version: "8.0.11-TiDB-v8.5.0" }); expect(await applyTakeoffMaterialCostMigration(tidb, source, { verifyOnly: true, dialect: "tidb" })).toMatchObject({ dialect: "tidb", lockUsed: false });
    expect(tidb.query.mock.calls.some(([sql]) => sql === LOCK)).toBe(false);
  });
  it("run先校验文件再连接，并确保失败也关闭连接", async () => {
    const db = fakeDb(); const createConnection = vi.fn(async () => db); const readFile = vi.fn(async () => source.bytes);
    await expect(runTakeoffMaterialCostMigration("offline-drizzle", { databaseUrl: "mysql://offline", readFile: readFile as any, createConnection: createConnection as any })).resolves.toMatchObject({ appliedStatements: 2 });
    expect(readFile).toHaveBeenCalledWith(join("offline-drizzle", "0106_takeoff_material_cost.sql")); expect(createConnection).toHaveBeenCalledWith("mysql://offline"); expect(db.end).toHaveBeenCalledOnce();
    const noConnection = vi.fn(); await expect(runTakeoffMaterialCostMigration("offline-drizzle", { databaseUrl: "mysql://offline", readFile: (async () => Buffer.from("DROP TABLE users;")) as any, createConnection: noConnection as any })).rejects.toThrow("MIGRATION_SHA_MISMATCH"); expect(noConnection).not.toHaveBeenCalled();
  });
  it("CLI参数只接受目录、verify-only和明确方言", () => {
    expect(parseTakeoffMaterialCostMigrationArguments(["drizzle"])).toEqual({ directory: "drizzle", verifyOnly: false, dialect: "mysql8" });
    expect(parseTakeoffMaterialCostMigrationArguments(["--verify-only", "--dialect=tidb", "drizzle"])).toEqual({ directory: "drizzle", verifyOnly: true, dialect: "tidb" });
    for (const args of [[], ["--no-lock", "drizzle"], ["drizzle", "--dialect=tidb"], ["--verify-only", "--verify-only", "drizzle"], ["drizzle", "--dialect=postgres"]]) expect(() => parseTakeoffMaterialCostMigrationArguments(args)).toThrow("INVALID_CONFIGURATION");
  });
});
