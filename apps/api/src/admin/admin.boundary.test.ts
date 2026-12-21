import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const SRC_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ADMIN_DIR = path.join(SRC_ROOT, 'admin');
const GENERATED_DIR = path.join(SRC_ROOT, 'generated');

// Literal scanning only. It detects direct delegate and table-name references.
// Computed delegates and dynamically built SQL are not detected; database
// privileges remain the final enforcement layer.
//
// Q-Identity-06 approves read-only grant resolution outside grant writers.
// Therefore grant identifiers/delegates are allowed only in AdminModule and the
// single read-only authorization resolver in CompaniesModule, while any grant
// write operation is forbidden outside AdminModule.
const READ_ONLY_AUTHORIZATION_RESOLVER = path.join(
  SRC_ROOT,
  'companies',
  'authorization-resolution.service.ts',
);

const GRANT_REFERENCE_PATTERNS = [
  { name: 'UserRole type or identifier', pattern: /\bUserRole\b/ },
  { name: 'UserPermission type or identifier', pattern: /\bUserPermission\b/ },
  { name: 'Prisma userRole delegate', pattern: /\buserRole\b/ },
  { name: 'Prisma userPermission delegate', pattern: /\buserPermission\b/ },
  { name: 'user_roles table reference', pattern: /\buser_roles\b/i },
  { name: 'user_permissions table reference', pattern: /\buser_permissions\b/i },
] as const;

const GRANT_WRITE_PATTERNS = [
  {
    name: 'Prisma userRole delegate',
    pattern: /\buserRole\s*\.\s*(?:create|createMany|update|updateMany|upsert|delete|deleteMany)\b/,
  },
  {
    name: 'Prisma userPermission delegate',
    pattern: /\buserPermission\s*\.\s*(?:create|createMany|update|updateMany|upsert|delete|deleteMany)\b/,
  },
  {
    name: 'user_roles table reference',
    pattern: /(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+"?user_roles"?/i,
  },
  {
    name: 'user_permissions table reference',
    pattern: /(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+"?user_permissions"?/i,
  },
] as const;

const COMPANY_MEMBER_WRITE_PATTERNS = [
  { name: 'Prisma companyMember delegate', pattern: /\bcompanyMember\b/ },
  { name: 'INSERT company_members', pattern: /INSERT\s+INTO\s+"?company_members"?/i },
  { name: 'UPDATE company_members', pattern: /UPDATE\s+"?company_members"?/i },
  { name: 'DELETE company_members', pattern: /DELETE\s+FROM\s+"?company_members"?/i },
] as const;

async function collectTypeScriptFiles(
  directory: string,
  options: { includeTests: boolean },
): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (fullPath === GENERATED_DIR) {
        continue;
      }
      files.push(...(await collectTypeScriptFiles(fullPath, options)));
    } else if (entry.isFile() && entry.name.endsWith('.ts')) {
      if (!options.includeTests && entry.name.endsWith('.test.ts')) {
        continue;
      }
      files.push(fullPath);
    }
  }
  return files;
}

function findViolations(
  source: string,
  patterns: readonly { readonly name: string; readonly pattern: RegExp }[],
): string[] {
  return patterns.filter(({ pattern }) => pattern.test(source)).map(({ name }) => name);
}

async function scanForbiddenGrantReferencesOutsideAllowed(): Promise<string[]> {
  const files = await collectTypeScriptFiles(SRC_ROOT, { includeTests: false });
  const violations: string[] = [];
  for (const file of files) {
    if (
      file.startsWith(`${ADMIN_DIR}${path.sep}`) ||
      file === READ_ONLY_AUTHORIZATION_RESOLVER
    ) {
      continue;
    }
    const source = await readFile(file, 'utf8');
    const found = findViolations(source, GRANT_REFERENCE_PATTERNS);
    if (found.length > 0) {
      violations.push(`${path.relative(SRC_ROOT, file)}: ${found.join(', ')}`);
    }
  }
  return violations;
}

async function scanForbiddenGrantWritesOutsideAdmin(): Promise<string[]> {
  const files = await collectTypeScriptFiles(SRC_ROOT, { includeTests: false });
  const violations: string[] = [];
  for (const file of files) {
    if (file.startsWith(`${ADMIN_DIR}${path.sep}`)) {
      continue;
    }
    const source = await readFile(file, 'utf8');
    const found = findViolations(source, GRANT_WRITE_PATTERNS);
    if (found.length > 0) {
      violations.push(`${path.relative(SRC_ROOT, file)}: ${found.join(', ')}`);
    }
  }
  return violations;
}

async function scanAdminForMemberWrites(): Promise<string[]> {
  const files = await collectTypeScriptFiles(ADMIN_DIR, { includeTests: false });
  const violations: string[] = [];
  for (const file of files) {
    const source = await readFile(file, 'utf8');
    const found = findViolations(source, COMPANY_MEMBER_WRITE_PATTERNS);
    if (found.length > 0) {
      violations.push(`${path.relative(SRC_ROOT, file)}: ${found.join(', ')}`);
    }
  }
  return violations;
}

describe('AdminModule ownership boundary', () => {
  it('keeps grant table identifiers and delegates inside AdminModule or the read-only resolver', async () => {
    const violations = await scanForbiddenGrantReferencesOutsideAllowed();
    expect(violations).toEqual([]);
  });

  it('keeps grant table writes inside AdminModule source', async () => {
    const violations = await scanForbiddenGrantWritesOutsideAdmin();
    expect(violations).toEqual([]);
  });

  it('keeps the authorization resolver read-only with no raw SQL', async () => {
    const source = await readFile(READ_ONLY_AUTHORIZATION_RESOLVER, 'utf8');
    expect(findViolations(source, GRANT_WRITE_PATTERNS)).toEqual([]);
    expect(source).not.toMatch(/\$(?:executeRaw|queryRaw|executeRawUnsafe|queryRawUnsafe)\b/);
  });

  it('keeps company_members write paths inside CompanyMembersModule', async () => {
    const violations = await scanAdminForMemberWrites();
    expect(violations).toEqual([]);
  });

  it('makes CompanyMembersModule call the narrow AdminMembershipGrantCleanup contract', async () => {
    const serviceSource = await readFile(
      path.join(SRC_ROOT, 'company-members', 'company-members.service.ts'),
      'utf8',
    );
    const moduleSource = await readFile(
      path.join(SRC_ROOT, 'company-members', 'company-members.module.ts'),
      'utf8',
    );
    const adminModuleSource = await readFile(
      path.join(ADMIN_DIR, 'admin.module.ts'),
      'utf8',
    );

    expect(serviceSource).toContain("from '../admin/admin.membership-grant-cleanup.js'");
    expect(serviceSource).toContain('AdminMembershipGrantCleanup');
    expect(serviceSource).toContain('revokeCompanyScopedGrants(');
    expect(serviceSource).not.toMatch(/\bAdminService\b|admin\.service\.js/);
    expect(moduleSource).toContain("from '../admin/admin.module.js'");
    expect(serviceSource).not.toMatch(/\buserPermission\b|\buser_permissions\b/);
    expect(adminModuleSource).toContain(
      'exports: [AdminMembershipGrantCleanup, AuthorizationCatalogProvisioningService, PlatformOperatorBootstrapService]',
    );
    expect(adminModuleSource).not.toContain('exports: [AdminService]');
  });

  it('keeps AdminService internal to AdminModule', async () => {
    const files = await collectTypeScriptFiles(SRC_ROOT, { includeTests: false });
    const violations: string[] = [];
    for (const file of files) {
      if (file.startsWith(`${ADMIN_DIR}${path.sep}`)) {
        continue;
      }
      const source = await readFile(file, 'utf8');
      if (/\bAdminService\b|admin\.service\.js/.test(source)) {
        violations.push(path.relative(SRC_ROOT, file));
      }
    }
    expect(violations).toEqual([]);
  });

  it('allows only CompanyMembersModule to consume the cleanup contract', async () => {
    const files = await collectTypeScriptFiles(SRC_ROOT, { includeTests: false });
    const companyMembersDir = `${path.join(SRC_ROOT, 'company-members')}${path.sep}`;
    const violations: string[] = [];
    for (const file of files) {
      if (file.startsWith(`${ADMIN_DIR}${path.sep}`)) {
        continue;
      }
      const source = await readFile(file, 'utf8');
      if (!/\bAdminMembershipGrantCleanup\b|admin\.membership-grant-cleanup\.js/.test(source)) {
        continue;
      }
      if (!file.startsWith(companyMembersDir)) {
        violations.push(path.relative(SRC_ROOT, file));
      }
    }
    expect(violations).toEqual([]);
  });

  it('detects forbidden grant writes and references in bad fixtures', () => {
    expect(
      findViolations(
        "prisma.userPermission.create({ data });\ntx.userRole.update({ where: { id }, data });",
        GRANT_WRITE_PATTERNS,
      ),
    ).toEqual([
      'Prisma userRole delegate',
      'Prisma userPermission delegate',
    ]);
    expect(
      findViolations('prisma.$executeRaw`UPDATE user_permissions SET revoked_at = now()`;', GRANT_WRITE_PATTERNS),
    ).toContain('user_permissions table reference');
    expect(
      findViolations('const leaked = db.user_permissions;', GRANT_REFERENCE_PATTERNS),
    ).toContain('user_permissions table reference');
  });

  it('detects forbidden company_members writes in a bad fixture', () => {
    expect(
      findViolations(
        'prisma.$executeRaw`UPDATE "company_members" SET status = \'removed\'`;',
        COMPANY_MEMBER_WRITE_PATTERNS,
      ),
    ).toEqual(['UPDATE company_members']);
    expect(
      findViolations('tx.companyMember.updateMany({ where: {} });', COMPANY_MEMBER_WRITE_PATTERNS),
    ).toEqual(['Prisma companyMember delegate']);
  });

  it('allows read-only company_members lock SQL in AdminRepository', () => {
    const lockSql =
      'tx.$queryRaw`SELECT "id", "status" FROM "company_members" WHERE "company_id" = ${companyId} FOR SHARE`;';
    expect(findViolations(lockSql, COMPANY_MEMBER_WRITE_PATTERNS)).toEqual([]);
  });
});
