import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import mysql from "mysql2/promise";

export const CONTRACT_DOCUMENT_MIGRATION = Object.freeze({
  file: "0102_mixed_rocket_racer.sql",
  sha256: "91ac5a419b5e4e348a1399ba85fb0a1b69da82c33956540074e62577a2af0f52",
});
export const CONTRACT_DOCUMENT_TABLE = "outsource_contracts";
export const CONTRACT_DOCUMENT_COLUMN = Object.freeze({ name: "contractDocument", type: "json" });
const APPROVED_STATEMENT = "ALTER TABLE `outsource_contracts` ADD `contractDocument` json;";
const LOCK = "yx_contract_document_0102";
const TABLE_QUERY = "SELECT * FROM information_schema.tables WHERE table_schema=? AND table_name=?";
const COLUMN_QUERY = "SELECT * FROM information_schema.columns WHERE table_schema=? AND table_name=? AND column_name=?";

const metadata = (row, key) => Object.hasOwn(row, key) ? row[key] : row[key.toLowerCase()];
const hasMetadata = (row, key) => row !== null && typeof row === "object" && (Object.hasOwn(row, key) || Object.hasOwn(row, key.toLowerCase()));
const fail = (code) => { throw new Error(code); };

export function validateContractDocumentMigration(source) {
  if (!source || source.file !== CONTRACT_DOCUMENT_MIGRATION.file || !Buffer.isBuffer(source.bytes)) fail("INVALID_MIGRATION_FILE");
  const sha256 = createHash("sha256").update(source.bytes).digest("hex");
  if (sha256 !== CONTRACT_DOCUMENT_MIGRATION.sha256 || source.expectedSha !== undefined && source.expectedSha !== CONTRACT_DOCUMENT_MIGRATION.sha256) fail("MIGRATION_SHA_MISMATCH");
  if (source.bytes.toString("utf8") !== APPROVED_STATEMENT) fail("UNEXPECTED_STATEMENT");
  return { file: source.file, sha256 };
}

function assertTable(row, databaseName) {
  if (!row || !["TABLE_SCHEMA", "TABLE_NAME", "TABLE_TYPE", "ENGINE"].every(key => hasMetadata(row, key)) ||
      metadata(row, "TABLE_SCHEMA") !== databaseName || metadata(row, "TABLE_NAME") !== CONTRACT_DOCUMENT_TABLE ||
      metadata(row, "TABLE_TYPE") !== "BASE TABLE" || metadata(row, "ENGINE") !== "InnoDB") fail("EXISTING_TABLE_SHAPE_MISMATCH");
}

function assertColumn(row, databaseName) {
  if (!row || !["TABLE_SCHEMA", "TABLE_NAME", "COLUMN_NAME", "COLUMN_TYPE", "DATA_TYPE", "IS_NULLABLE", "COLUMN_DEFAULT", "EXTRA", "GENERATION_EXPRESSION"].every(key => hasMetadata(row, key)) ||
      metadata(row, "TABLE_SCHEMA") !== databaseName || metadata(row, "TABLE_NAME") !== CONTRACT_DOCUMENT_TABLE ||
      metadata(row, "COLUMN_NAME") !== CONTRACT_DOCUMENT_COLUMN.name || metadata(row, "COLUMN_TYPE") !== CONTRACT_DOCUMENT_COLUMN.type ||
      metadata(row, "DATA_TYPE") !== CONTRACT_DOCUMENT_COLUMN.type || metadata(row, "IS_NULLABLE") !== "YES" ||
      metadata(row, "COLUMN_DEFAULT") !== null || metadata(row, "EXTRA") !== "" || metadata(row, "GENERATION_EXPRESSION") !== "") fail("EXISTING_COLUMN_SHAPE_MISMATCH");
}

async function preflight(db, databaseName, requireColumn = false) {
  const [tables] = await db.query(TABLE_QUERY, [databaseName, CONTRACT_DOCUMENT_TABLE]);
  if (!Array.isArray(tables) || tables.length !== 1) fail("CONTRACT_TABLE_MISSING");
  assertTable(tables[0], databaseName);
  const [columns] = await db.query(COLUMN_QUERY, [databaseName, CONTRACT_DOCUMENT_TABLE, CONTRACT_DOCUMENT_COLUMN.name]);
  if (!Array.isArray(columns) || columns.length > 1) fail("CONTRACT_COLUMN_METADATA_INVALID");
  if (columns.length === 1) assertColumn(columns[0], databaseName);
  if (requireColumn && columns.length !== 1) fail("VERIFY_ONLY_MISSING_COLUMN");
  return columns.length === 1;
}

const lockSuccess = (rows, key) => Array.isArray(rows) && rows.length === 1 && [1, "1"].includes(rows[0]?.[key]);

export async function applyContractDocumentMigration(db, source, { verifyOnly = false, dialect = "mysql8" } = {}) {
  const migration = validateContractDocumentMigration(source);
  if (typeof verifyOnly !== "boolean" || !["mysql8", "tidb"].includes(dialect)) fail("INVALID_CONFIGURATION");
  const [context] = await db.query("SELECT DATABASE() AS databaseName, VERSION() AS serverVersion");
  const databaseName = context?.[0]?.databaseName;
  const serverVersion = context?.[0]?.serverVersion;
  const supported = dialect === "mysql8"
    ? /^8\./.test(serverVersion) && !/tidb|mariadb/i.test(serverVersion)
    : /tidb/i.test(serverVersion);
  if (typeof databaseName !== "string" || !databaseName || typeof serverVersion !== "string" || !supported) fail("UNSUPPORTED_DATABASE_DIALECT");
  let locked = false;
  let failure;
  try {
    if (dialect === "mysql8") {
      const [lockRows] = await db.query("SELECT GET_LOCK(?, 30) AS acquired", [LOCK]);
      if (!lockSuccess(lockRows, "acquired")) fail("MIGRATION_BUSY");
      locked = true;
    }
    let present = await preflight(db, databaseName, verifyOnly);
    let appliedStatements = 0;
    let skippedStatements = 0;
    if (verifyOnly) skippedStatements = 1;
    else if (present) skippedStatements = 1;
    else {
      try {
        await db.query(APPROVED_STATEMENT);
        appliedStatements = 1;
      } catch (error) {
        if (error?.errno !== 1060 && error?.code !== "ER_DUP_FIELDNAME") throw new Error("MIGRATION_DDL_FAILED_IMPLICIT_COMMIT_PARTIAL_COMPLETION_POSSIBLE", { cause: error });
        skippedStatements = 1;
      }
      present = await preflight(db, databaseName, true);
    }
    if (!present) fail("MIGRATION_NOT_VERIFIED");
    return { ok: true, migration, verified: true, verifyOnly, dialect, lockUsed: locked, appliedStatements, skippedStatements, historyUnchanged: true, businessDataWritten: false, migrationHistoryWritten: false, ddlImplicitCommit: true };
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    if (locked) {
      try {
        const [releaseRows] = await db.query("SELECT RELEASE_LOCK(?) AS released", [LOCK]);
        if (!lockSuccess(releaseRows, "released")) fail("MIGRATION_LOCK_RELEASE_FAILED");
      } catch (error) {
        const releaseError = error?.message === "MIGRATION_LOCK_RELEASE_FAILED" ? error : new Error("MIGRATION_LOCK_RELEASE_FAILED", { cause: error });
        if (failure) throw new AggregateError([failure, releaseError], "MIGRATION_AND_LOCK_RELEASE_FAILED");
        throw releaseError;
      }
    }
  }
}

export async function runContractDocumentMigration(directory, { databaseUrl = process.env.DATABASE_URL, verifyOnly = false, dialect = "mysql8" } = {}) {
  if (typeof directory !== "string" || !directory || typeof databaseUrl !== "string" || !databaseUrl) fail("INVALID_CONFIGURATION");
  const source = { file: CONTRACT_DOCUMENT_MIGRATION.file, bytes: await fs.readFile(path.join(directory, CONTRACT_DOCUMENT_MIGRATION.file)), expectedSha: CONTRACT_DOCUMENT_MIGRATION.sha256 };
  validateContractDocumentMigration(source);
  const db = await mysql.createConnection(databaseUrl);
  let failure;
  try { return await applyContractDocumentMigration(db, source, { verifyOnly, dialect }); }
  catch (error) { failure = error; throw error; }
  finally {
    try { await db.end(); }
    catch (error) { if (failure) throw new AggregateError([failure, error], "MIGRATION_AND_CONNECTION_CLOSE_FAILED"); throw new Error("MIGRATION_CONNECTION_CLOSE_FAILED", { cause: error }); }
  }
}

if (process.argv[1] && path.basename(process.argv[1]) === "apply-contract-document-migration.mjs" && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const directory = process.argv[2];
    const verifyOnly = process.argv.includes("--verify-only");
    const dialect = process.argv.includes("--dialect=tidb") ? "tidb" : "mysql8";
    const { config } = await import("dotenv");
    config({ quiet: true, override: false });
    console.log(JSON.stringify(await runContractDocumentMigration(directory, { verifyOnly, dialect })));
  } catch {
    console.error("合同正文列0102迁移/核验未完成：仅允许固定SHA和固定单列SQL；请核对MySQL8/TiDB、outsource_contracts表及contractDocument可空JSON列。不会回填历史合同或写入业务数据。");
    process.exitCode = 1;
  }
}
