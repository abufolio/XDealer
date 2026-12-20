/**
 * Architecture rules for the XDealer monorepo.
 *
 * Source of truth: `docs/architecture/BACKEND_ARCHITECTURE.md` §4 and
 * `docs/architecture-review/IMPLEMENTATION_READINESS_GATE.md` (IR-05, which
 * names dependency-cruiser as the no-cycle gate).
 *
 * Allowed direction: apps/api and apps/web → packages/shared (public entry
 * only); tooling config → nothing. No app-to-app import, no shared-to-app
 * import, no framework inside `packages/shared`.
 *
 * The graph is a SOURCE graph. `tsConfig.fileName` points at
 * `tsconfig.boundaries.json`, which maps `@xdealer/shared` to
 * `packages/shared/src/index.ts`. A build of `packages/shared` is therefore
 * not needed, and a stale `dist` cannot hide or invent an edge.
 *
 * Package manifest declarations are enforced separately, by
 * `scripts/manifest-policy.mjs` (`pnpm check:boundaries` runs both).
 *
 * `pnpm test:boundaries` proves that every rule here rejects a bad fixture.
 */
module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      comment:
        'A cycle between modules, of any depth, is a design defect (IR-05). Type-only imports count too.',
      from: {},
      to: { circular: true },
    },
    {
      name: 'api-to-web',
      severity: 'error',
      comment:
        'apps/api must not import apps/web implementation code, through a static or a dynamic import.',
      from: { path: '^apps/api/' },
      to: { path: '^apps/web/' },
    },
    {
      name: 'web-to-api',
      severity: 'error',
      comment:
        'apps/web must not import apps/api implementation code, through a static or a dynamic import.',
      from: { path: '^apps/web/' },
      to: { path: '^apps/api/' },
    },
    {
      name: 'shared-to-app',
      severity: 'error',
      comment: 'packages/shared must stay independent of both applications.',
      from: { path: '^packages/shared/' },
      to: { path: '^apps/' },
    },
    {
      name: 'shared-runtime-to-config',
      severity: 'error',
      comment:
        'Tooling is not a runtime dependency. packages/shared/src (and its build config) must not import packages/config code. A devDependency on @xdealer/config and a tsconfig that extends it are tooling references: they are not module imports, so they are not edges and do not break this rule.',
      from: { path: '^packages/shared/' },
      to: { path: '^packages/config/' },
    },
    {
      name: 'shared-framework-free',
      severity: 'error',
      comment:
        'packages/shared holds framework-independent contracts. NestJS, Next.js, React, Prisma and the API-only libraries stay out.',
      from: { path: '^packages/shared/' },
      to: {
        path: '(^|/)(@nestjs|next|react|react-dom|@prisma|prisma|class-validator|class-transformer|helmet|pino|rxjs)(/|$)',
      },
    },
    {
      name: 'config-to-implementation',
      severity: 'error',
      comment: 'packages/config is tooling only. It must not import app or shared code.',
      from: { path: '^packages/config/' },
      to: { path: '^(apps/|packages/shared/)' },
    },
    {
      name: 'config-not-runtime',
      severity: 'error',
      comment:
        'Only the root ESLint entry may load tooling config. No package imports it at runtime.',
      from: { pathNot: '^(packages/config/|eslint\\.config\\.mjs$)' },
      to: { path: '^packages/config/(eslint|tsconfig)/' },
    },
    {
      name: 'shared-public-entry',
      severity: 'error',
      comment:
        'Consumers use the @xdealer/shared entry point. Deep paths into its src or dist are not a contract. This also covers `@xdealer/shared/src/...` specifiers, which resolve into the package source.',
      from: { pathNot: '^packages/shared/' },
      to: {
        path: '^packages/shared/(src|dist)/',
        pathNot: '^packages/shared/(src|dist)/index\\.(ts|js)$',
      },
    },
    {
      name: 'config-public-entry',
      severity: 'error',
      comment: 'Consumers use the documented config entry points, not random internal files.',
      from: { pathNot: '^packages/config/' },
      to: {
        path: '^packages/config/(eslint|tsconfig)/',
        pathNot:
          '^packages/config/eslint/base\\.mjs$|^packages/config/tsconfig/(base|node|nextjs)\\.json$',
      },
    },
    {
      name: 'audit-repository-private',
      severity: 'error',
      comment:
        'AuditRepository is private to AuditModule. Other modules must call AuditService.record(tx, input) and must not write audit_logs directly.',
      from: { path: '^apps/api/src/', pathNot: '^apps/api/src/audit/' },
      to: { path: '^apps/api/src/audit/audit\\.repository\\.ts$' },
    },
    {
      name: 'audit-internal-private',
      severity: 'error',
      comment:
        'Only AuditModule, AuditService and AuditRecordInput are public audit entries. Other modules must not import audit internals such as redaction code.',
      from: { path: '^apps/api/src/', pathNot: '^apps/api/src/audit/' },
      to: {
        path: '^apps/api/src/audit/',
        pathNot: '^apps/api/src/audit/(audit\\.module|audit\\.service|audit\\.types)\\.ts$',
      },
    },
    {
      name: 'no-unresolvable',
      severity: 'error',
      comment:
        'An import that does not resolve hides a real dependency. The graph is built from source, so a missing dist must not appear here.',
      from: {},
      to: { couldNotResolve: true },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    // Build output is not source. `packages/shared/dist` is left visible on
    // purpose: the checker asserts that no build output enters the graph, so
    // an accidental import into `dist` is reported instead of dropped. The
    // generated Prisma Client lives under `src` for the TypeScript build but
    // is not authored source, so it is excluded from the architecture graph.
    exclude: {
      path: '(^|/)apps/[^/]+/(dist|\\.next)/|(^|/)coverage/|^apps/api/src/generated/prisma/',
    },
    // A type-resolution-only config. It is not used by tsc or by any build.
    tsConfig: { fileName: 'tsconfig.boundaries.json' },
    tsPreCompilationDeps: true,
    // `exportsFields` is required: `typescript-eslint` is reached through its
    // `exports` map.
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default'],
    },
    reporterOptions: {
      text: { highlightFocused: true },
    },
  },
};
