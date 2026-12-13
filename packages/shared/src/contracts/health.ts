/**
 * Health contracts. Framework-independent: no Node.js and no HTTP library.
 *
 * Readiness semantics follow docs/infrastructure/DEPLOYMENT.md §6:
 * - liveness is separate from readiness;
 * - core readiness depends on the database only;
 * - S3-compatible storage is a separate capability signal.
 */

/** Dependencies whose failure makes the core API unready. */
export const CORE_DEPENDENCIES = ['database'] as const;

/** Capabilities that are reported separately and never block core readiness. */
export const OPTIONAL_DEPENDENCIES = ['storage'] as const;

export type CoreDependency = (typeof CORE_DEPENDENCIES)[number];
export type OptionalDependency = (typeof OPTIONAL_DEPENDENCIES)[number];
export type DependencyName = CoreDependency | OptionalDependency;

/** `not_configured` means no client exists yet in this bootstrap stage. */
export type DependencyState = 'ok' | 'unavailable' | 'not_configured';

export interface LivenessResponse {
  readonly status: 'ok';
  readonly service: string;
}

export interface ReadinessResponse {
  readonly status: 'ready' | 'not_ready';
  readonly dependencies: Readonly<Record<CoreDependency, DependencyState>> &
    Partial<Readonly<Record<OptionalDependency, DependencyState>>>;
}

export function isCoreDependency(name: string): name is CoreDependency {
  return (CORE_DEPENDENCIES as readonly string[]).includes(name);
}

export function isOptionalDependency(name: string): name is OptionalDependency {
  return (OPTIONAL_DEPENDENCIES as readonly string[]).includes(name);
}
