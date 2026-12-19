import { execSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = process.cwd();
const SRC_DIR = join(ROOT, 'src');

function walkFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry)) {
      results.push(full);
    }
  }
  return results;
}

const failures = [];

// 1. Zero parseFloat() calls in src/
const srcFiles = walkFiles(SRC_DIR);
for (const file of srcFiles) {
  const rel = relative(ROOT, file).replaceAll('\\', '/');
  const content = readFileSync(file, 'utf8');
  if (/\bparseFloat\s*\(/.test(content)) {
    failures.push(`Forbidden parseFloat() found in ${rel}`);
  }
}

// 2. Zero hard-deletes on ledger_entries or audit_log in src/
const hardDeletePattern = /\b(ledgerEntries|ledger_entries|auditLog|audit_log)\s*\.\s*(delete|bulkDelete|clear)\s*\(/;
const sqlDeletePattern = /DELETE\s+FROM\s+(ledger_entries|audit_log)\b/i;

for (const file of srcFiles) {
  const rel = relative(ROOT, file).replaceAll('\\', '/');
  const content = readFileSync(file, 'utf8');
  if (hardDeletePattern.test(content) || sqlDeletePattern.test(content)) {
    failures.push(`Forbidden hard-delete on ledger_entries/audit_log found in ${rel}`);
  }
}

// 3. Zero tracked secrets / DB / backup files in git
try {
  const tracked = execSync('git ls-files', { encoding: 'utf8' })
    .split(/\r?\n/)
    .filter(Boolean);
  const forbiddenFilePattern = /(^|\/)\.env($|\.(?!example$))|\.(db|db-wal|db-shm|sqlite|sqlite3|saltrack|pem|key)$/i;
  for (const file of tracked) {
    if (forbiddenFilePattern.test(file)) {
      failures.push(`Forbidden tracked sensitive/DB file: ${file}`);
    }
  }
} catch (err) {
  failures.push(`Failed to inspect git tracked files: ${err.message}`);
}

if (failures.length > 0) {
  console.error('SalTrack invariant audit FAILED:');
  for (const f of failures) {
    console.error(`  - ${f}`);
  }
  process.exit(1);
}

console.log(
  `SalTrack invariant audit PASSED (${srcFiles.length} src files scanned, 0 parseFloat, 0 hard-deletes on ledger/audit, 0 tracked secret/DB files).`,
);
