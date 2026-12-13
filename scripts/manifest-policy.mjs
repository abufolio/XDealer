/**
 * Workspace dependency policy for the XDealer monorepo.
 *
 * Import rules (`.dependency-cruiser.cjs`) only see what the code imports.
 * A package can declare a dependency it never imports, and a wrong section
 * (`dependencies` instead of `devDependencies`) is not an import at all. This
 * module checks the `package.json` declarations themselves.
 *
 * Policy:
 *   apps/api         @xdealer/shared runtime, @xdealer/config dev only
 *   apps/web         @xdealer/shared runtime, @xdealer/config dev only
 *   packages/shared  @xdealer/config dev only
 *   packages/config  no workspace dependency, in any section
 *
 * The root manifest is out of scope: its dependencies are tooling, not
 * workspace packages.
 *
 * Run: `node scripts/manifest-policy.mjs`
 */

import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEPENDENCY_SECTIONS = [
  'dependencies',
  'devDependencies',
  'optionalDependencies',
  'peerDependencies',
];

/** Workspace package directory (posix) → section → allowed workspace names. */
export const WORKSPACE_DEPENDENCY_POLICY = {
  'apps/api': {
    dependencies: ['@xdealer/shared'],
    devDependencies: ['@xdealer/config'],
  },
  'apps/web': {
    dependencies: ['@xdealer/shared'],
    devDependencies: ['@xdealer/config'],
  },
  'packages/shared': {
    devDependencies: ['@xdealer/config'],
  },
  'packages/config': {},
};

function allowedList(policy, section) {
  return policy[section] ?? [];
}

function describeAllowed(policy) {
  const parts = [];
  for (const section of DEPENDENCY_SECTIONS) {
    const names = allowedList(policy, section);
    if (names.length > 0) {
      parts.push(`${section}: ${names.join(', ')}`);
    }
  }
  return parts.length > 0 ? parts.join('; ') : 'no workspace dependency in any section';
}

/**
 * Read every workspace manifest under `apps/*` and `packages/*`.
 * A directory without a manifest is not a package and is skipped.
 */
export async function readWorkspaceManifests(rootDir) {
  const packages = [];

  for (const group of ['apps', 'packages']) {
    let entries;
    try {
      entries = await readdir(path.join(rootDir, group), { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (!entry.isDirectory()) {
        continue;
      }
      const dir = `${group}/${entry.name}`;
      const manifestPath = path.join(rootDir, group, entry.name, 'package.json');
      let raw;
      try {
        raw = await readFile(manifestPath, 'utf8');
      } catch {
        continue;
      }
      let manifest;
      try {
        manifest = JSON.parse(raw);
      } catch (error) {
        throw new Error(`${dir}/package.json is not valid JSON: ${error.message}`);
      }
      packages.push({ dir, name: manifest.name, manifest });
    }
  }

  return packages.sort((left, right) => left.dir.localeCompare(right.dir));
}

/**
 * Check every manifest against the policy.
 *
 * A dependency entry is in scope when its range uses the `workspace:`
 * protocol, or when its name is a real workspace package. External packages
 * are not covered by this policy.
 */
export async function checkWorkspaceManifests(rootDir) {
  const packages = await readWorkspaceManifests(rootDir);
  const known = new Set(packages.map((entry) => entry.name));
  const violations = [];

  for (const pkg of packages) {
    const policy = WORKSPACE_DEPENDENCY_POLICY[pkg.dir];

    if (policy === undefined) {
      violations.push({
        rule: 'manifest-package-not-in-policy',
        dir: pkg.dir,
        name: pkg.name,
        message: `${pkg.dir} (${pkg.name}) has no entry in WORKSPACE_DEPENDENCY_POLICY.`,
      });
      continue;
    }

    for (const section of DEPENDENCY_SECTIONS) {
      const declared = pkg.manifest[section] ?? {};

      for (const [dependency, range] of Object.entries(declared)) {
        const workspaceRange = typeof range === 'string' && range.startsWith('workspace:');
        const workspacePackage = known.has(dependency);

        if (!workspaceRange && !workspacePackage) {
          continue;
        }

        if (!workspacePackage) {
          violations.push({
            rule: 'manifest-workspace-unknown-package',
            dir: pkg.dir,
            name: pkg.name,
            section,
            dependency,
            message: `${pkg.dir} declares "${dependency}" in ${section}, but no workspace package has that name.`,
          });
          continue;
        }

        if (!allowedList(policy, section).includes(dependency)) {
          violations.push({
            rule: 'manifest-workspace-forbidden-dependency',
            dir: pkg.dir,
            name: pkg.name,
            section,
            dependency,
            message: `${pkg.dir} declares "${dependency}" in ${section}; this package allows ${describeAllowed(policy)}.`,
          });
        }
      }
    }
  }

  return { packages, violations };
}

async function main() {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const { packages, violations } = await checkWorkspaceManifests(repoRoot);

  if (violations.length > 0) {
    console.error('Manifest dependency policy FAILED:');
    for (const violation of violations) {
      console.error(`  [${violation.rule}] ${violation.message}`);
    }
    process.exitCode = 1;
    return;
  }

  const summary = packages.map((pkg) => `${pkg.dir} (${pkg.name})`).join(', ');
  console.log(`Manifest dependency policy passed: ${packages.length} workspace packages.`);
  console.log(`  ${summary}`);
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
