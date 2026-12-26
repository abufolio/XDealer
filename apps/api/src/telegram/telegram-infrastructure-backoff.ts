export const TELEGRAM_INFRASTRUCTURE_BACKOFF_DELAYS = [1, 2, 4, 8, 16, 30] as const;

export interface InfrastructureBackoffState {
  consecutiveFailures: number;
}

export function nextInfrastructureDelaySeconds(
  state: InfrastructureBackoffState,
  jitterMs = 0,
): number {
  const index = Math.min(state.consecutiveFailures, TELEGRAM_INFRASTRUCTURE_BACKOFF_DELAYS.length - 1);
  const base = TELEGRAM_INFRASTRUCTURE_BACKOFF_DELAYS[index] ?? 30;
  const jitter = Math.max(0, Math.min(999, Math.trunc(jitterMs))) / 1000;
  return base + jitter;
}

export function resetInfrastructureBackoff(state: InfrastructureBackoffState): void {
  state.consecutiveFailures = 0;
}

export function incrementInfrastructureBackoff(state: InfrastructureBackoffState): void {
  state.consecutiveFailures += 1;
}