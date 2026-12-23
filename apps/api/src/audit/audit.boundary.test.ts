import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const SRC_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AUDIT_DIR = path.join(SRC_ROOT, 'audit');
const GENERATED_DIR = path.join(SRC_ROOT, 'generated');

// Static literal scanning only. It detects direct delegate, repository and
// table-name references, including literal raw SQL calls ($executeRaw,
// $queryRaw, $executeRawUnsafe and $queryRawUnsafe). It cannot prevent computed
// delegate access or dynamically constructed SQL table names. Database
// privileges remain the final ownership enforcement layer. An AST ban on all
// raw SQL outside AuditModule is not added because the health check legitimately
// uses $queryRaw for `SELECT 1`.
const AUDIT_WRITE_PATTERNS = [
  { name: 'Prisma auditLog delegate', pattern: /\bauditLog\b/ },
  { name: 'AuditRepository reference', pattern: /\bAuditRepository\b/ },
  { name: 'audit_logs table reference', pattern: /\baudit_logs\b/i },
] as const;

async function collectTypeScriptFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (fullPath === AUDIT_DIR || fullPath === GENERATED_DIR) {
        continue;
      }
      files.push(...(await collectTypeScriptFiles(fullPath)));
    } else if (entry.isFile() && entry.name.endsWith('.ts') && !entry.name.includes('.test.')) {
      files.push(fullPath);
    }
  }
  return files;
}

function findAuditOwnershipViolations(source: string): string[] {
  return AUDIT_WRITE_PATTERNS.filter(({ pattern }) => pattern.test(source)).map(
    ({ name }) => name,
  );
}

describe('audit ownership boundary', () => {
  it('keeps literal audit_logs access inside AuditModule', async () => {
    // Dependency-cruiser blocks imports. This test blocks literal delegate,
    // repository and table-name references in apps/api/src TypeScript files.
    // It does not block dynamic SQL or computed properties; database privileges
    // remain the final enforcement layer for writes.
    const files = await collectTypeScriptFiles(SRC_ROOT);
    const violations: string[] = [];

    for (const file of files) {
      const source = await readFile(file, 'utf8');
      if (findAuditOwnershipViolations(source).length > 0) {
        violations.push(path.relative(SRC_ROOT, file));
      }
    }

    expect(files.length).toBeGreaterThan(0);
    expect(violations).toEqual([]);
  });

  it.each([
    [
      'Prisma delegate access',
      'prisma.auditLog.create({ data });',
      'Prisma auditLog delegate',
    ],
    [
      'destructured Prisma delegate access',
      'const { auditLog } = prisma;',
      'Prisma auditLog delegate',
    ],
    [
      'AuditRepository import',
      "import { AuditRepository } from '../audit/audit.repository.js';",
      'AuditRepository reference',
    ],
    [
      '$executeRaw tagged template write',
      'prisma.$executeRaw`INSERT INTO audit_logs (id) VALUES (1)`;',
      'audit_logs table reference',
    ],
    [
      '$queryRaw tagged template write',
      'prisma.$queryRaw`UPDATE audit_logs SET action = $1`;',
      'audit_logs table reference',
    ],
    [
      '$executeRawUnsafe write',
      'prisma.$executeRawUnsafe("DELETE FROM audit_logs");',
      'audit_logs table reference',
    ],
    [
      '$queryRawUnsafe write',
      "prisma.$queryRawUnsafe('INSERT INTO \\\"public\\\".\\\"audit_logs\\\" (id) VALUES (1)');",
      'audit_logs table reference',
    ],
    [
      'schema-qualified SQL write in another spelling',
      'prisma.$executeRawUnsafe("UPDATE \\"public\\".\\"audit_logs\\" SET action = $1");',
      'audit_logs table reference',
    ],
  ] as const)('detects %s', (_name, source, expectedRule) => {
    expect(findAuditOwnershipViolations(source)).toContain(expectedRule);
  });

  it('does not flag raw SQL against unrelated tables', () => {
    const safeSource =
      'prisma.$executeRaw`UPDATE "public"."companies" SET name = $1 WHERE id = $2`;';
    expect(findAuditOwnershipViolations(safeSource)).toEqual([]);
  });

  it('documents that dynamic table names and computed delegates bypass literal scanning', () => {
    const dynamicSql =
      "const table = ['audit', 'logs'].join('_');\n" +
      'await prisma.$executeRawUnsafe(`INSERT INTO "${table}" (id) VALUES ($1)`, id);';
    expect(findAuditOwnershipViolations(dynamicSql)).toEqual([]);

    const computedDelegate =
      "const delegate = 'audit' + 'Log';\n" +
      'await prisma[delegate].create({ data });';
    expect(findAuditOwnershipViolations(computedDelegate)).toEqual([]);
  });
});
