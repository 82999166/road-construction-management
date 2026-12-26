import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const migrationsDir = join(root, 'drizzle');
const journalPath = join(migrationsDir, 'meta', '_journal.json');
const migrationFiles = readdirSync(migrationsDir)
  .filter(file => /^\d{4}_.+\.sql$/.test(file))
  .sort();

const prefixes = new Map();
for (const file of migrationFiles) {
  const prefix = file.slice(0, 4);
  prefixes.set(prefix, [...(prefixes.get(prefix) ?? []), file]);
}

const duplicatePrefixes = [...prefixes.entries()].filter(([, files]) => files.length > 1);
if (duplicatePrefixes.length > 0) {
  console.error('发现重复迁移编号：');
  for (const [prefix, files] of duplicatePrefixes) {
    console.error(`- ${prefix}: ${files.join(', ')}`);
  }
  process.exit(1);
}

const journal = JSON.parse(readFileSync(journalPath, 'utf8'));
const missingJournalFiles = journal.entries
  .map(entry => `${entry.tag}.sql`)
  .filter(file => !existsSync(join(migrationsDir, file)));

if (missingJournalFiles.length > 0) {
  console.error(`迁移日志引用了缺失文件：${missingJournalFiles.join(', ')}`);
  process.exit(1);
}

const issues = [];
const logged = new Set();
for (const [index, entry] of journal.entries.entries()) {
  if (logged.has(entry.tag) || entry.idx !== index || !Number.isSafeInteger(entry.when) ||
      (index > 0 && entry.when <= journal.entries[index - 1].when)) {
    issues.push(`${entry.tag}: 日志重复、索引不连续或迁移时间未递增`);
  }
  logged.add(entry.tag);
}
for (const file of migrationFiles) {
  if (!logged.has(file.slice(0, -4))) issues.push(`${file}: 未登记到迁移日志`);
  const text = readFileSync(join(migrationsDir, file), 'utf8');
  const segments = text.split('--> statement-breakpoint');
  if (segments.slice(0, -1).some(segment => !segment.trim())) {
    issues.push(`${file}: 存在空语句段（尾部分隔符或连续分隔符会导致空查询）`);
  }
  const additions = new Set();
  for (const segment of segments) {
    // 识别 Drizzle 生成器常见的顶层语句边界；复杂动态 SQL 仍由迁移执行器与集成测试校验。
    const sql = segment.replace(/^\s*--.*$/gm, '').trim();
    if (/;\s*\n\s*(?:CREATE|ALTER|DROP|INSERT|UPDATE|DELETE|RENAME)\s/i.test(sql)) {
      issues.push(`${file}: 多条 SQL 之间缺少 statement-breakpoint`);
    }
    const match = /^ALTER\s+TABLE\s+`(\w+)`\s+ADD\s+(?:COLUMN\s+)?`(\w+)`/i.exec(sql);
    if (!match) continue;
    const key = `${match[1]}.${match[2]}`.toLowerCase();
    if (additions.has(key)) issues.push(`${file}: 重复新增列 ${key}`);
    additions.add(key);
  }
}
if (issues.length) {
  console.error(issues.join('\n'));
  process.exit(1);
}
console.log(`迁移卫生检查通过：${migrationFiles.length} 个迁移文件，${journal.entries.length} 条日志记录。`);
