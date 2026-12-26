export interface LeaseRenewalRequest {
  readonly renew: () => Promise<boolean>;
}

export class TelegramLeaseHeartbeat {
  readonly #intervalMs: number;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #running = false;
  #stopped = false;

  constructor(intervalMs: number) {
    this.#intervalMs = intervalMs;
  }

  start(request: LeaseRenewalRequest): void {
    if (this.#running || this.#stopped) return;
    this.#running = true;
    const tick = async (): Promise<void> => {
      if (this.#stopped) return;
      try {
        const ok = await request.renew();
        if (!ok) {
          this.stop();
        }
      } catch {
        this.stop();
      }
      if (!this.#stopped) {
        this.#timer = setTimeout(tick, this.#intervalMs);
      }
    };
    this.#timer = setTimeout(tick, this.#intervalMs);
  }

  stop(): void {
    this.#stopped = true;
    this.#running = false;
    if (this.#timer !== null) {
      clearTimeout(this.#timer);
      this.#timer = null;
    }
  }

  get isRunning(): boolean {
    return this.#running;
  }
}