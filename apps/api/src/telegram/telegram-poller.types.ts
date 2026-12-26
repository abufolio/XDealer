export type TelegramPollerLifecycleState =
  | 'disabled'
  | 'starting'
  | 'running'
  | 'idle'
  | 'backoff'
  | 'stopping'
  | 'stopped';

export interface TelegramPollerStatus {
  readonly state: TelegramPollerLifecycleState;
  readonly inFlight: boolean;
  readonly consecutiveInfrastructureFailures: number;
  readonly infrastructureFailureCount: number;
  readonly lastSuccessfulPollAt: Date | null;
  readonly lastProcessedAt: Date | null;
  readonly processedCount: number;
  readonly ignoredCount: number;
  readonly retryCount: number;
  readonly failedCount: number;
  readonly reclaimedCount: number;
  readonly leaseLostCount: number;
}

export interface TelegramPollerConfig {
  readonly idleIntervalMs: number;
  readonly handlerProcessingTargetMs: number;
  readonly maxAttempts: number;
  readonly heartbeatIntervalMs: number;
  readonly shutdownDrainMs: number;
  readonly maintenanceIntervalMs: number;
  readonly cleanupBatchSize: number;
  readonly maxMaintenanceBatches: number;
  readonly infrastructureJitterMs: number;
}

export const DEFAULT_TELEGRAM_POLLER_CONFIG: TelegramPollerConfig = {
  idleIntervalMs: 1000,
  handlerProcessingTargetMs: 2000,
  maxAttempts: 5,
  heartbeatIntervalMs: 10000,
  shutdownDrainMs: 10000,
  maintenanceIntervalMs: 3600000,
  cleanupBatchSize: 100,
  maxMaintenanceBatches: 10,
  infrastructureJitterMs: 250,
};