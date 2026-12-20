/**
 * Negative tests for `.dependency-cruiser.cjs`.
 *
 * A good rule must reject a bad import. This script builds a throwaway
 * workspace in the system temp folder, adds one bad case per rule, runs
 * dependency-cruiser with the real rule file, and asserts that every case is
 * reported by the rule that owns it. Legal files must stay clean.
 *
 * The fixture has no `node_modules` build of `@xdealer/shared` and no `dist`:
 * its tsconfig maps `@xdealer/shared` to the fixture source, exactly like the
 * real `tsconfig.boundaries.json`. Resolution therefore never depends on a
 * build.
 *
 * Run: `node scripts/verify-dependency-rules.mjs` (or `pnpm test:boundaries`).
 */

import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ruleFile = path.join(repoRoot, '.dependency-cruiser.cjs');

const FILES = {
  'tsconfig.json': JSON.stringify({
    compilerOptions: {
      target: 'ES2023',
      module: 'NodeNext',
      moduleResolution: 'NodeNext',
      strict: true,
      noEmit: true,
      baseUrl: '.',
      paths: {
        '@xdealer/shared': ['./packages/shared/src/index.ts'],
        '@xdealer/shared/*': ['./packages/shared/src/*'],
      },
    },
    include: ['**/*.ts', '**/*.mjs'],
  }),

  // Legal files: these must never be reported.
  'apps/api/src/main.ts': 'export const started = true;\n',
  'apps/api/src/legal.ts': "import { started } from './main.js';\n\nexport const legal = started;\n",
  'apps/api/src/legal-shared.ts':
    "import { contract } from '@xdealer/shared';\n\nexport const legal = contract;\n",
  'apps/web/app/page.ts': 'export const page = 1;\n',
  'packages/shared/src/index.ts': "export { contract } from './contracts/health.js';\n",
  'packages/shared/src/contracts/health.ts': 'export const contract = 1;\n',
  'eslint.config.mjs': "import base from './packages/config/eslint/base.mjs';\n\nexport default base;\n",
  'packages/config/eslint/base.mjs': 'export default [{ rules: {} }];\n',
  // Tooling reference to config: a tsconfig `extends`, not a module import.
  'packages/config/tsconfig/base.json': '{}\n',
  'packages/shared/tsconfig.json': JSON.stringify({
    extends: '../config/tsconfig/base.json',
    include: ['src/**/*.ts'],
  }),

  // apps/api → apps/web, value import.
  'apps/api/src/bad-to-web.ts': "import { page } from '../../web/app/page.js';\n\nexport const bad = page;\n",
  // apps/api → apps/web, type-only import. The policy counts it.
  'apps/api/src/bad-to-web-type.ts':
    "import type { page } from '../../web/app/page.js';\n\nexport type Bad = typeof page;\n",
  // apps/api → apps/web, dynamic import.
  'apps/api/src/bad-to-web-dynamic.ts':
    "export const bad = async () => (await import('../../web/app/page.js')).page;\n",
  // apps/web → apps/api.
  'apps/web/app/bad-to-api.ts':
    "import { started } from '../../api/src/main.js';\n\nexport const bad = started;\n",
  // packages/shared → apps.
  'packages/shared/src/bad-to-app.ts':
    "import { started } from '../../../apps/api/src/main.js';\n\nexport const bad = started;\n",
  // packages/shared → application framework.
  'packages/shared/src/bad-framework.ts':
    "import { Module } from '@nestjs/common';\n\nexport const bad = Module;\n",
  // packages/shared runtime source → tooling config.
  'packages/shared/src/bad-to-config.ts':
    "import base from '../../../packages/config/eslint/base.mjs';\n\nexport const bad = base;\n",
  // packages/config → application implementation.
  'packages/config/eslint/bad-config-to-app.mjs':
    "import { started } from '../../../apps/api/src/main.js';\n\nexport default started;\n",
  // an app importing the tooling config at runtime.
  'apps/api/src/bad-config-import.ts':
    "import base from '../../../packages/config/eslint/base.mjs';\n\nexport const bad = base;\n",
  // deep relative import into the shared package internals.
  'apps/api/src/bad-deep-import.ts':
    "import { contract } from '../../../packages/shared/src/contracts/health.js';\n\nexport const bad = contract;\n",
  // deep import through the package name, bypassing the public exports entry.
  'apps/api/src/bad-deep-package-import.ts':
    "import { contract } from '@xdealer/shared/src/contracts/health.js';\n\nexport const bad = contract;\n",
  // direct import of the private audit repository outside AuditModule.
  'apps/api/src/audit/audit.repository.ts': 'export class AuditRepository {}\n',
  'apps/api/src/audit/audit.service.ts':
    "import { AuditRepository } from './audit.repository.js';\n\nexport const allowed = AuditRepository;\n",
  'apps/api/src/bad-audit-repository.ts':
    "import { AuditRepository } from './audit/audit.repository.js';\n\nexport const bad = AuditRepository;\n",
  // import of another audit internal outside AuditModule.
  'apps/api/src/bad-audit-internal.ts':
    "import { redactAuditPayload } from './audit/audit.redaction.js';\n\nexport const bad = redactAuditPayload;\n",
  'apps/api/src/audit/audit.redaction.ts': 'export const redactAuditPayload = () => {};\n',
  // module cycle.
  'apps/api/src/cycle-a.ts': "import { b } from './cycle-b.js';\n\nexport const a = b;\n",
  'apps/api/src/cycle-b.ts': "import { a } from './cycle-a.js';\n\nexport const b = a;\n",
  // stub so the framework import resolves inside the fixture
  'node_modules/@nestjs/common/package.json': JSON.stringify({
    name: '@nestjs/common',
    version: '0.0.0',
    main: './index.js',
  }),
  'node_modules/@nestjs/common/index.js': 'export const Module = 1;\n',
};

/** One bad file per rule. Each case must be reported by the named rule. */
const CASES = [
  { file: 'apps/api/src/bad-to-web.ts', rule: 'api-to-web', kind: 'static import' },
  { file: 'apps/api/src/bad-to-web-type.ts', rule: 'api-to-web', kind: 'type-only import' },
  { file: 'apps/api/src/bad-to-web-dynamic.ts', rule: 'api-to-web', kind: 'dynamic import()' },
  { file: 'apps/web/app/bad-to-api.ts', rule: 'web-to-api', kind: 'static import' },
  { file: 'packages/shared/src/bad-to-app.ts', rule: 'shared-to-app', kind: 'static import' },
  {
    file: 'packages/shared/src/bad-framework.ts',
    rule: 'shared-framework-free',
    kind: 'framework package',
  },
  {
    file: 'packages/shared/src/bad-to-config.ts',
    rule: 'shared-runtime-to-config',
    kind: 'runtime import of tooling',
  },
  {
    file: 'packages/config/eslint/bad-config-to-app.mjs',
    rule: 'config-to-implementation',
    kind: 'static import',
  },
  {
    file: 'apps/api/src/bad-config-import.ts',
    rule: 'config-not-runtime',
    kind: 'runtime import of tooling',
  },
  {
    file: 'apps/api/src/bad-deep-import.ts',
    rule: 'shared-public-entry',
    kind: 'deep relative import',
  },
  {
    // The shared package exports only '.', so a source subpath never resolves.
    // dependency-cruiser reports it as unresolvable, which is an error here.
    // A deep import that does resolve (a relative path) is caught by
    // `shared-public-entry` above.
    file: 'apps/api/src/bad-deep-package-import.ts',
    rule: 'no-unresolvable',
    kind: 'package subpath @xdealer/shared/src/... (not exported)',
  },
  {
    file: 'apps/api/src/bad-audit-repository.ts',
    rule: 'audit-repository-private',
    kind: 'direct AuditRepository import',
  },
  {
    file: 'apps/api/src/bad-audit-internal.ts',
    rule: 'audit-internal-private',
    kind: 'audit internal import',
  },
  { file: 'apps/api/src/cycle-a.ts', rule: 'no-circular', kind: 'cycle' },
];

const LEGAL_FILES = [
  'apps/api/src/main.ts',
  'apps/api/src/legal.ts',
  'apps/api/src/legal-shared.ts',
  'apps/api/src/audit/audit.service.ts',
  'apps/web/app/page.ts',
  'packages/shared/src/index.ts',
  'packages/shared/src/contracts/health.ts',
  'eslint.config.mjs',
  'packages/config/eslint/base.mjs',
];

/** Locate the dependency-cruiser entry script without relying on a .bin shim. */
async function resolveBin() {
  const packageDir = path.join(repoRoot, 'node_modules', 'dependency-cruiser');
  const pkg = JSON.parse(await readFile(path.join(packageDir, 'package.json'), 'utf8'));
  if (pkg.name !== 'dependency-cruiser') {
    throw new Error('dependency-cruiser is not installed at the workspace root');
  }
  return path.resolve(packageDir, pkg.bin['dependency-cruiser']);
}

function wrapperConfig(fixtureDir) {
  return `const base = require(${JSON.stringify(ruleFile)});
module.exports = {
  ...base,
  options: {
    ...base.options,
    baseDir: ${JSON.stringify(fixtureDir)},
    tsConfig: { fileName: ${JSON.stringify(path.join(fixtureDir, 'tsconfig.json'))} },
  },
};
`;
}

async function main() {
  const fixtureDir = await mkdtemp(path.join(tmpdir(), 'xdealer-boundaries-'));

  try {
    for (const [relative, content] of Object.entries(FILES)) {
      const target = path.join(fixtureDir, relative);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, content, 'utf8');
    }

    const configPath = path.join(fixtureDir, 'dc.cjs');
    await writeFile(configPath, wrapperConfig(fixtureDir), 'utf8');

    const bin = await resolveBin();

    let report;
    try {
      const result = await run(
        process.execPath,
        [
          bin,
          'apps/api/src',
          'apps/web/app',
          'packages/shared/src',
          'packages/config/eslint',
          'eslint.config.mjs',
          '--config',
          configPath,
          '--output-type',
          'json',
        ],
        { cwd: fixtureDir, maxBuffer: 10 * 1024 * 1024 },
      );
      report = JSON.parse(result.stdout);
    } catch (error) {
      const stdout = typeof error.stdout === 'string' ? error.stdout : '';
      if (stdout === '') {
        throw error;
      }
      // Violations make dependency-cruiser exit with 1; that is expected here.
      report = JSON.parse(stdout);
    }

    const violations = report.summary.violations ?? [];
    const failures = [];

    for (const testCase of CASES) {
      const hit = violations.find(
        (violation) => violation.from === testCase.file && violation.rule.name === testCase.rule,
      );
      if (hit === undefined) {
        const seen = violations
          .filter((violation) => violation.from === testCase.file)
          .map((violation) => violation.rule.name);
        failures.push(
          `${testCase.file} (${testCase.kind}) did not trigger "${testCase.rule}"${
            seen.length > 0 ? `; reported rules: ${seen.join(', ')}` : '; not reported at all'
          }`,
        );
        continue;
      }
      console.log(`PASS  ${testCase.rule}  ←  ${testCase.file} (${testCase.kind})`);
    }

    for (const legal of LEGAL_FILES) {
      const reported = violations.filter((violation) => violation.from === legal);
      if (reported.length > 0) {
        failures.push(
          `legal file reported: ${legal} → ${reported.map((violation) => violation.to).join(', ')}`,
        );
      }
    }

    // A tsconfig `extends` is tooling, not a module import: shared's own
    // tsconfig extends the config package and must not become an edge.
    const sharedTsconfig = report.modules.find(
      (module) => module.source === 'packages/shared/tsconfig.json',
    );
    if (sharedTsconfig !== undefined) {
      failures.push('packages/shared/tsconfig.json became a module in the graph');
    }
    const sharedConfigEdge = violations.find(
      (violation) =>
        violation.from.startsWith('packages/shared/') &&
        violation.rule.name === 'shared-runtime-to-config' &&
        violation.from !== 'packages/shared/src/bad-to-config.ts',
    );
    if (sharedConfigEdge !== undefined) {
      failures.push(
        `tooling reference reported as runtime: ${sharedConfigEdge.from} → ${sharedConfigEdge.to}`,
      );
    }

    if (violations.length === 0) {
      failures.push('the fixture produced no violations at all');
    }

    if (failures.length > 0) {
      console.error('Boundary negative tests FAILED:');
      for (const failure of failures) {
        console.error(`  - ${failure}`);
      }
      console.error(
        `Rules that fired: ${[...new Set(violations.map((violation) => violation.rule.name))].join(', ') || '(none)'}`,
      );
      process.exitCode = 1;
      return;
    }

    console.log(
      `Boundary negative tests passed: ${CASES.length} bad cases across ${new Set(CASES.map((entry) => entry.rule)).size} rules, ${violations.length} violations total.`,
    );
    console.log(`Legal files stayed clean: ${LEGAL_FILES.length}.`);
  } finally {
    await rm(fixtureDir, { recursive: true, force: true });
  }
}

await main();
