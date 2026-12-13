/**
 * Boundary gate for the real tree: source imports + workspace manifests.
 *
 * Steps:
 *   1. Check every workspace `package.json` against `scripts/manifest-policy.mjs`.
 *   2. Run dependency-cruiser with `.dependency-cruiser.cjs` on the source tree.
 *   3. Assert the graph is a source graph: no build output, and
 *      `packages/shared/src/index.ts` is present, so a silent skip fails.
 *
 * Run: `pnpm check:boundaries` (or `node scripts/check-boundaries.mjs`).
 * Needs no build: `tsconfig.boundaries.json` maps `@xdealer/shared` to source.
 */

import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { checkWorkspaceManifests } from './manifest-policy.mjs';

const run = promisify(execFile);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const TARGETS = [
  'apps/api/src',
  'apps/web/app',
  'packages/shared/src',
  'packages/config/eslint',
  'eslint.config.mjs',
];

const SHARED_ENTRY = 'packages/shared/src/index.ts';
// Third-party packages ship their own `dist`; only workspace build output matters.
const BUILD_OUTPUT = /(^|\/)(dist|\.next)\//;

async function resolveBin() {
  const packageDir = path.join(repoRoot, 'node_modules', 'dependency-cruiser');
  const pkg = JSON.parse(await readFile(path.join(packageDir, 'package.json'), 'utf8'));
  if (pkg.name !== 'dependency-cruiser') {
    throw new Error('dependency-cruiser is not installed at the workspace root');
  }
  return path.resolve(packageDir, pkg.bin['dependency-cruiser']);
}

async function cruise() {
  const bin = await resolveBin();
  const args = [...TARGETS, '--config', '.dependency-cruiser.cjs', '--output-type', 'json'];

  try {
    const { stdout } = await run(process.execPath, [bin, ...args], {
      cwd: repoRoot,
      maxBuffer: 20 * 1024 * 1024,
    });
    return JSON.parse(stdout);
  } catch (error) {
    const stdout = typeof error.stdout === 'string' ? error.stdout : '';
    if (stdout === '') {
      throw error;
    }
    // Rule violations make dependency-cruiser exit with 1.
    return JSON.parse(stdout);
  }
}

async function main() {
  const failures = [];

  const manifests = await checkWorkspaceManifests(repoRoot);
  if (manifests.violations.length > 0) {
    for (const violation of manifests.violations) {
      failures.push(`[${violation.rule}] ${violation.message}`);
    }
  }
  console.log(
    `Manifest policy: ${manifests.packages.length} workspace packages, ${manifests.violations.length} violations.`,
  );

  const report = await cruise();
  const modules = report.modules ?? [];
  const violations = report.summary.violations ?? [];
  const buildOutput = modules.filter(
    (module) => !module.source.includes('/node_modules/') && BUILD_OUTPUT.test(module.source),
  );

  if (buildOutput.length > 0) {
    failures.push(
      `build output entered the graph: ${buildOutput.map((module) => module.source).join(', ')}`,
    );
  }

  if (!modules.some((module) => module.source === SHARED_ENTRY)) {
    failures.push(`${SHARED_ENTRY} is not in the graph; @xdealer/shared imports were not followed`);
  }

  for (const violation of violations) {
    failures.push(`[${violation.rule.name}] ${violation.from} → ${violation.to}`);
  }

  const dependencies = modules.reduce((total, module) => total + module.dependencies.length, 0);
  console.log(
    `Source graph: ${modules.length} modules, ${dependencies} dependencies, ${buildOutput.length} build-output modules.`,
  );
  console.log(`Boundary rules: ${violations.length} violations.`);

  if (failures.length > 0) {
    console.error('Boundary check FAILED:');
    for (const failure of failures) {
      console.error(`  ${failure}`);
    }
    process.exitCode = 1;
    return;
  }

  console.log('Boundary check passed.');
}

await main();
