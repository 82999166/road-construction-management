import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import mysql from "mysql2/promise";

export const TAKEOFF_MATERIAL_COST_MIGRATION = Object.freeze({
  file: "0106_takeoff_material_cost.sql",
  sha256: "c18485b1308bbbd7b0a653c59bcd3f90846ff7fcc8230bbe0d79995aff39f0dd",
});
export const TAKEOFF_MATERIAL_COST_TABLE = "measurement_takeoff_records";
export const TAKEOFF_MATERIAL_COST_COLUMNS = Object.freeze([
  Object.freeze({ name: "materialCostSource", columnType: "enum('self_purchase','project_supplied')", dataType: "enum" }),
  Object.freeze({ name: "materialCost", columnType: "decimal(16,2)", dataType: "decimal" }),
]);
const APPROVED_STATEMENTS = Object.freeze([
  "ALTER TABLE `measurement_takeoff_records` ADD COLUMN `materialCostSource` enum('self_purchase','project_supplied') NULL;",
  "ALTER TABLE `measurement_takeoff_records` ADD COLUMN `materialCost` decimal(16,2) NULL;",
]);
const LOCK = "yx_measurement_takeoff_material_cost_0106";
const TABLE_QUERY = "SELECT * FROM information_schema.tables WHERE table_schema=? AND table_name=?";
const COLUMN_QUERY = "SELECT * FROM information_schema.columns WHERE table_schema=? AND table_name=? AND column_name IN (?,?) ORDER BY ordinal_position";

const has = (row, key) => row !== null && typeof row === "object" && (Object.hasOwn(row, key) || Object.hasOwn(row, key.toLowerCase()));
const value = (row, key) => Object.hasOwn(row, key) ? row[key] : row[key.toLowerCase()];
const fail = (message, cause) => { throw new Error(message, cause ? { cause } : undefined); };
const locked = (rows, key) => Array.isArray(rows) && rows.length === 1 && [1, "1"].includes(rows[0]?.[key]);

export function splitTakeoffMaterialCostMigrationStatements(bytes) {
  if (!Buffer.isBuffer(bytes)) fail("INVALID_MIGRATION_FILE");
  const statements = bytes.toString("utf8").split("--> statement-breakpoint").map(sql => sql.trim());
  if (statements.length !== APPROVED_STATEMENTS.length || statements.some((sql, i) => sql !== APPROVED_STATEMENTS[i])) fail("UNEXPECTED_STATEMENT");
  return statements;
}

export function validateTakeoffMaterialCostMigration(source) {
  if (!source || source.file !== TAKEOFF_MATERIAL_COST_MIGRATION.file || !Buffer.isBuffer(source.bytes)) fail("INVALID_MIGRATION_FILE");
  const sha256 = createHash("sha256").update(source.bytes).digest("hex");
  if (sha256 !== TAKEOFF_MATERIAL_COST_MIGRATION.sha256 || (source.expectedSha !== undefined && source.expectedSha !== TAKEOFF_MATERIAL_COST_MIGRATION.sha256)) fail("MIGRATION_SHA_MISMATCH");
  splitTakeoffMaterialCostMigrationStatements(source.bytes);
  return { ...TAKEOFF_MATERIAL_COST_MIGRATION };
}

function assertTable(row, databaseName) {
  if (!row || !["TABLE_SCHEMA", "TABLE_NAME", "TABLE_TYPE", "ENGINE"].every(key => has(row, key)) ||
      value(row, "TABLE_SCHEMA") !== databaseName || value(row, "TABLE_NAME") !== TAKEOFF_MATERIAL_COST_TABLE ||
      value(row, "TABLE_TYPE") !== "BASE TABLE" || value(row, "ENGINE") !== "InnoDB") fail("EXISTING_TABLE_SHAPE_MISMATCH");
}
function assertColumn(row, spec, databaseName) {
  const required = ["TABLE_SCHEMA", "TABLE_NAME", "COLUMN_NAME", "COLUMN_TYPE", "DATA_TYPE", "IS_NULLABLE", "COLUMN_DEFAULT", "EXTRA", "GENERATION_EXPRESSION"];
  if (!row || !required.every(key => has(row, key)) || value(row, "TABLE_SCHEMA") !== databaseName ||
      value(row, "TABLE_NAME") !== TAKEOFF_MATERIAL_COST_TABLE || value(row, "COLUMN_NAME") !== spec.name ||
      value(row, "COLUMN_TYPE") !== spec.columnType || value(row, "DATA_TYPE") !== spec.dataType ||
      value(row, "IS_NULLABLE") !== "YES" || value(row, "COLUMN_DEFAULT") !== null || value(row, "EXTRA") !== "" ||
      value(row, "GENERATION_EXPRESSION") !== "") fail("EXISTING_COLUMN_SHAPE_MISMATCH");
}
async function preflight(db, databaseName, complete = false) {
  const [tables] = await db.query(TABLE_QUERY, [databaseName, TAKEOFF_MATERIAL_COST_TABLE]);
  if (!Array.isArray(tables) || tables.length !== 1) fail("TAKEOFF_TABLE_MISSING");
  assertTable(tables[0], databaseName);
  const [rows] = await db.query(COLUMN_QUERY, [databaseName, TAKEOFF_MATERIAL_COST_TABLE, ...TAKEOFF_MATERIAL_COST_COLUMNS.map(column => column.name)]);
  if (!Array.isArray(rows)) fail("COLUMN_METADATA_INVALID");
  const present = new Set();
  for (const row of rows) {
    const name = has(row, "COLUMN_NAME") ? value(row, "COLUMN_NAME") : undefined;
    const spec = TAKEOFF_MATERIAL_COST_COLUMNS.find(column => column.name === name);
    if (!spec || present.has(name)) fail("EXISTING_COLUMN_SHAPE_MISMATCH");
    assertColumn(row, spec, databaseName);
    present.add(name);
  }
  if (complete && present.size !== TAKEOFF_MATERIAL_COST_COLUMNS.length) fail("VERIFY_ONLY_MISSING_COLUMNS");
  return present;
}

export async function applyTakeoffMaterialCostMigration(db, source, { verifyOnly = false, dialect = "mysql8" } = {}) {
  const migration = validateTakeoffMaterialCostMigration(source);
  if (typeof verifyOnly !== "boolean" || !["mysql8", "tidb"].includes(dialect) || (dialect === "tidb" && !verifyOnly)) fail("INVALID_CONFIGURATION");
  const [context] = await db.query("SELECT DATABASE() AS databaseName, VERSION() AS serverVersion");
  const databaseName = context?.[0]?.databaseName;
  const version = context?.[0]?.serverVersion;
  if (!Array.isArray(context) || context.length !== 1 || typeof databaseName !== "string" || !databaseName || typeof version !== "string") fail("DATABASE_NOT_CONFIGURED");
  if (dialect === "mysql8" ? (!/^8\./.test(version) || /tidb|mariadb/i.test(version)) : !/tidb/i.test(version)) fail("UNSUPPORTED_DATABASE_DIALECT");
  let lockHeld = false;
  let failure;
  try {
    if (dialect === "mysql8") {
      let rows;
      try { [rows] = await db.query("SELECT GET_LOCK(?, 30) AS acquired", [LOCK]); } catch (error) { fail("MIGRATION_LOCK_UNSUPPORTED", error); }
      if (!locked(rows, "acquired")) fail("MIGRATION_BUSY");
      lockHeld = true;
    }
    let present = await preflight(db, databaseName, verifyOnly);
    let appliedStatements = 0;
    let skippedStatements = verifyOnly ? APPROVED_STATEMENTS.length : 0;
    if (!verifyOnly) {
      for (const [index, spec] of TAKEOFF_MATERIAL_COST_COLUMNS.entries()) {
        if (index > 0) present = await preflight(db, databaseName);
        if (present.has(spec.name)) { skippedStatements++; continue; }
        try { await db.query(APPROVED_STATEMENTS[index]); appliedStatements++; }
        catch (error) {
          if (error?.errno !== 1060 && error?.code !== "ER_DUP_FIELDNAME") fail("MIGRATION_DDL_FAILED_IMPLICIT_COMMIT_PARTIAL_COMPLETION_POSSIBLE", error);
          skippedStatements++;
        }
        present = await preflight(db, databaseName);
        if (!present.has(spec.name)) fail("EXISTING_COLUMN_SHAPE_MISMATCH");
      }
      await preflight(db, databaseName, true);
    }
    return { ok: true, migration, verified: true, verifyOnly, dialect, lockUsed: lockHeld, appliedStatements, skippedStatements, newColumnCount: 2, table: TAKEOFF_MATERIAL_COST_TABLE, historyUnchanged: true, businessDataWritten: false, migrationHistoryWritten: false, ddlImplicitCommit: true };
  } catch (error) { failure = error; throw error; }
  finally {
    if (lockHeld) {
      try {
        const [rows] = await db.query("SELECT RELEASE_LOCK(?) AS released", [LOCK]);
        if (!locked(rows, "released")) fail("MIGRATION_LOCK_RELEASE_FAILED");
      } catch (error) {
        const releaseError = error?.message === "MIGRATION_LOCK_RELEASE_FAILED" ? error : new Error("MIGRATION_LOCK_RELEASE_FAILED", { cause: error });
        if (failure) throw new AggregateError([failure, releaseError], "MIGRATION_AND_LOCK_RELEASE_FAILED");
        throw releaseError;
      }
    }
  }
}

export async function runTakeoffMaterialCostMigration(directory, { databaseUrl = process.env.DATABASE_URL, readFile = fs.readFile, createConnection = mysql.createConnection, expectedSha = TAKEOFF_MATERIAL_COST_MIGRATION.sha256, verifyOnly = false, dialect = "mysql8" } = {}) {
  if (typeof directory !== "string" || !directory || typeof databaseUrl !== "string" || !databaseUrl || typeof readFile !== "function" || typeof createConnection !== "function" || expectedSha !== TAKEOFF_MATERIAL_COST_MIGRATION.sha256) fail("INVALID_CONFIGURATION");
  const source = { file: TAKEOFF_MATERIAL_COST_MIGRATION.file, bytes: await readFile(path.join(directory, TAKEOFF_MATERIAL_COST_MIGRATION.file)), expectedSha };
  validateTakeoffMaterialCostMigration(source);
  const db = await createConnection(databaseUrl);
  let failure;
  try { return await applyTakeoffMaterialCostMigration(db, source, { verifyOnly, dialect }); }
  catch (error) { failure = error; throw error; }
  finally {
    try { await db.end(); } catch (error) { if (failure) throw new AggregateError([failure, error], "MIGRATION_AND_CONNECTION_CLOSE_FAILED"); throw new Error("MIGRATION_CONNECTION_CLOSE_FAILED", { cause: error }); }
  }
}

export function parseTakeoffMaterialCostMigrationArguments(args) {
  let verifyOnly = false; let dialect = "mysql8"; let directory; let dialectSet = false;
  for (const arg of args) {
    if (arg === "--verify-only" && !verifyOnly) verifyOnly = true;
    else if (arg.startsWith("--dialect=") && !dialectSet) { dialect = arg.slice(10); dialectSet = true; }
    else if (!arg.startsWith("-") && directory === undefined) directory = arg;
    else fail("INVALID_CONFIGURATION");
  }
  if (!directory || !["mysql8", "tidb"].includes(dialect) || (dialect === "tidb" && !verifyOnly)) fail("INVALID_CONFIGURATION");
  return { directory, verifyOnly, dialect };
}

if (process.argv[1] && path.basename(process.argv[1]) === "apply-takeoff-material-cost-migration.mjs" && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const options = parseTakeoffMaterialCostMigrationArguments(process.argv.slice(2));
    const { config } = await import("dotenv"); config({ quiet: true, override: false });
    console.log(JSON.stringify(await runTakeoffMaterialCostMigration(options.directory, options)));
  } catch {
    console.error("收方材料费用0106迁移/核验未完成：仅允许固定SHA和两条固定SQL；请核对MySQL8、基表及两列精确元数据。DDL隐式提交，不能事务回滚；不会回填历史数据或写入迁移历史。");
    process.exitCode = 1;
  }
}
