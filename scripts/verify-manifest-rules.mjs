/**
 * Negative and positive tests for `scripts/manifest-policy.mjs`.
 *
 * Each case builds a throwaway workspace in the system temp folder, writes
 * the manifests of the case, runs the real policy function, and asserts the
 * expected rule. Legal manifests must produce no violation. The temp folder
 * is removed when the run ends.
 *
 * Run: `node scripts/verify-manifest-rules.mjs` (or `pnpm test:boundaries`).
 */

import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { checkWorkspaceManifests } from './manifest-policy.mjs';

const manifest = (name, fields = {}) => JSON.stringify({ name, version: '0.0.0', ...fields }, null, 2);

// Legal baseline: every package follows the policy.
const BASE = {
  'apps/api/package.json': manifest('@xdealer/api', {
    dependencies: { '@xdealer/shared': 'workspace:*' },
    devDependencies: { '@xdealer/config': 'workspace:*' },
  }),
  'apps/web/package.json': manifest('@xdealer/web', {
    dependencies: { '@xdealer/shared': 'workspace:*' },
    devDependencies: { '@xdealer/config': 'workspace:*' },
  }),
  'packages/shared/package.json': manifest('@xdealer/shared', {
    devDependencies: { '@xdealer/config': 'workspace:*' },
  }),
  // External tooling in a tooling package must stay legal.
  'packages/config/package.json': manifest('@xdealer/config', {
    devDependencies: { 'typescript-eslint': '8.75.0' },
  }),
};

const CASES = [
  {
    name: 'legal baseline (policy table satisfied)',
    expect: null,
  },
  {
    name: 'legal: packages/shared → @xdealer/config as devDependency',
    allowExpected: true,
  },
  {
    name: 'packages/config → apps/api as dependency',
    expect: { rule: 'manifest-workspace-forbidden-dependency', section: 'dependencies' },
    overlay: {
      'packages/config/package.json': manifest('@xdealer/config', {
        devDependencies: { 'typescript-eslint': '8.75.0' },
        dependencies: { '@xdealer/api': 'workspace:*' },
      }),
    },
  },
  {
    name: 'packages/config → packages/shared as devDependency',
    expect: { rule: 'manifest-workspace-forbidden-dependency', section: 'devDependencies' },
    overlay: {
      'packages/config/package.json': manifest('@xdealer/config', {
        devDependencies: { 'typescript-eslint': '8.75.0', '@xdealer/shared': 'workspace:*' },
      }),
    },
  },
  {
    name: 'packages/shared → @xdealer/config as runtime dependency',
    expect: { rule: 'manifest-workspace-forbidden-dependency', section: 'dependencies' },
    overlay: {
      'packages/shared/package.json': manifest('@xdealer/shared', {
        dependencies: { '@xdealer/config': 'workspace:*' },
        devDependencies: { '@xdealer/config': 'workspace:*' },
      }),
    },
  },
  {
    name: 'packages/shared → @xdealer/config as optionalDependency',
    expect: { rule: 'manifest-workspace-forbidden-dependency', section: 'optionalDependencies' },
    overlay: {
      'packages/shared/package.json': manifest('@xdealer/shared', {
        devDependencies: { '@xdealer/config': 'workspace:*' },
        optionalDependencies: { '@xdealer/config': 'workspace:*' },
      }),
    },
  },
  {
    name: 'packages/shared → @xdealer/config as peerDependency',
    expect: { rule: 'manifest-workspace-forbidden-dependency', section: 'peerDependencies' },
    overlay: {
      'packages/shared/package.json': manifest('@xdealer/shared', {
        devDependencies: { '@xdealer/config': 'workspace:*' },
        peerDependencies: { '@xdealer/config': 'workspace:*' },
      }),
    },
  },
  {
    name: 'apps/api → apps/web as dependency (app to app)',
    expect: { rule: 'manifest-workspace-forbidden-dependency', section: 'dependencies' },
    overlay: {
      'apps/api/package.json': manifest('@xdealer/api', {
        dependencies: { '@xdealer/shared': 'workspace:*', '@xdealer/web': 'workspace:*' },
        devDependencies: { '@xdealer/config': 'workspace:*' },
      }),
    },
  },
  {
    name: 'apps/web → apps/api as peerDependency (bypass attempt)',
    expect: { rule: 'manifest-workspace-forbidden-dependency', section: 'peerDependencies' },
    overlay: {
      'apps/web/package.json': manifest('@xdealer/web', {
        dependencies: { '@xdealer/shared': 'workspace:*' },
        devDependencies: { '@xdealer/config': 'workspace:*' },
        peerDependencies: { '@xdealer/api': 'workspace:*' },
      }),
    },
  },
  {
    name: 'apps/api → non-existent workspace package',
    expect: { rule: 'manifest-workspace-unknown-package', section: 'devDependencies' },
    overlay: {
      'apps/api/package.json': manifest('@xdealer/api', {
        dependencies: { '@xdealer/shared': 'workspace:*' },
        devDependencies: { '@xdealer/config': 'workspace:*', '@xdealer/ghost': 'workspace:*' },
      }),
    },
  },
  {
    name: 'legal: apps/web → @xdealer/shared runtime, @xdealer/config dev',
    allowExpected: true,
  },
];

async function runCase(fixtureRoot, testCase) {
  const files = { ...BASE, ...(testCase.overlay ?? {}) };

  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(fixtureRoot, relative);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content, 'utf8');
  }

  const { violations } = await checkWorkspaceManifests(fixtureRoot);

  if (testCase.expect === null || testCase.allowExpected === true) {
    return violations.length === 0
      ? null
      : `expected no violation, got ${violations.map((violation) => `[${violation.rule}] ${violation.message}`).join(' ')}`;
  }

  const { rule, section } = testCase.expect;
  const match = violations.find(
    (violation) => violation.rule === rule && violation.section === section,
  );

  if (match === undefined) {
    return `expected [${rule}] in ${section}, got ${violations.map((violation) => `[${violation.rule}] ${violation.section ?? '-'}`).join(', ') || 'no violation'}`;
  }

  return null;
}

async function main() {
  let failed = 0;

  for (const [index, testCase] of CASES.entries()) {
    const fixtureRoot = await mkdtemp(path.join(tmpdir(), `xdealer-manifests-${index}-`));
    try {
      const failure = await runCase(fixtureRoot, testCase);
      if (failure === null) {
        console.log(`PASS  ${testCase.name}`);
      } else {
        failed += 1;
        console.error(`FAIL  ${testCase.name}: ${failure}`);
      }
    } finally {
      await rm(fixtureRoot, { recursive: true, force: true });
    }
  }

  if (failed > 0) {
    console.error(`Manifest negative tests FAILED: ${failed} of ${CASES.length} cases.`);
    process.exitCode = 1;
    return;
  }

  console.log(`Manifest negative tests passed: ${CASES.length} cases.`);
}

await main();
