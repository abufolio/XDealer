/**
 * Memory-only authentication session state.
 *
 * LIMITATION: tokens live only in this JavaScript module's memory. Reloading
 * the page intentionally clears the session. This is a development and test
 * foundation, not a production browser token transport. No localStorage,
 * sessionStorage, IndexedDB, or cookie persistence is used here.
 *
 * `generation` changes on a new login and on logout. Refresh results are
 * written only when their original generation is still current. This prevents
 * an old refresh response from overwriting a newer login or resurrecting a
 * logged-out session.
 */

export interface SessionTokens {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly expiresIn: number;
}

export interface SessionSnapshot {
  readonly accessToken: string | null;
  readonly refreshToken: string | null;
  readonly expiresIn: number | null;
  readonly generation: number;
}

export type SessionListener = () => void;

export class SessionSupersededError extends Error {
  constructor() {
    super('The authentication session changed while a request was in flight.');
    this.name = 'SessionSupersededError';
  }
}

function requireToken(value: string, label: string): void {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`${label} must be a non-empty string.`);
  }
}

function validateTokens(tokens: SessionTokens): void {
  requireToken(tokens.accessToken, 'Access token');
  requireToken(tokens.refreshToken, 'Refresh token');
  if (!Number.isFinite(tokens.expiresIn) || tokens.expiresIn < 0) {
    throw new Error('Token expiry must be a non-negative number.');
  }
}

export class MemorySessionStore {
  #snapshot: SessionSnapshot = Object.freeze({
    accessToken: null,
    refreshToken: null,
    expiresIn: null,
    generation: 0,
  });
  readonly #listeners = new Set<SessionListener>();

  subscribe = (listener: SessionListener): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  getSnapshot = (): SessionSnapshot => this.#snapshot;

  getGeneration = (): number => this.#snapshot.generation;

  isCurrentGeneration(generation: number): boolean {
    return this.#snapshot.generation === generation;
  }

  /** Start a new authenticated session. Any older generation becomes stale. */
  establish(tokens: SessionTokens): SessionSnapshot {
    validateTokens(tokens);
    this.#setSnapshot({
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresIn: tokens.expiresIn,
      generation: this.#snapshot.generation + 1,
    });
    return this.#snapshot;
  }

  /**
   * Apply a rotated token pair only when the session generation is unchanged.
   * Returns false when the result is stale. It never creates a session.
   */
  rotate(expectedGeneration: number, tokens: SessionTokens): boolean {
    validateTokens(tokens);
    if (
      !this.isCurrentGeneration(expectedGeneration) ||
      this.#snapshot.refreshToken === null
    ) {
      return false;
    }
    this.#setSnapshot({
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresIn: tokens.expiresIn,
      generation: this.#snapshot.generation,
    });
    return true;
  }

  /** Clear the session and invalidate all operations bound to older generations. */
  clear(): SessionSnapshot {
    this.#setSnapshot({
      accessToken: null,
      refreshToken: null,
      expiresIn: null,
      generation: this.#snapshot.generation + 1,
    });
    return this.#snapshot;
  }

  /** Clear only when the caller still belongs to the current generation. */
  clearIfGeneration(generation: number): boolean {
    if (!this.isCurrentGeneration(generation)) {
      return false;
    }
    this.clear();
    return true;
  }

  #setSnapshot(next: SessionSnapshot): void {
    this.#snapshot = Object.freeze(next);
    for (const listener of [...this.#listeners]) {
      listener();
    }
  }
}

export function createMemorySessionStore(): MemorySessionStore {
  return new MemorySessionStore();
}

/** Shared browser-memory session used by the default API client. */
export const sessionStore = createMemorySessionStore();
