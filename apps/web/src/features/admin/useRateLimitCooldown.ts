'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { sessionStore } from '../../lib/api/session';

export interface RateLimitCooldown {
  /** Whole seconds left, rounded up. Zero when the cooldown is inactive. */
  readonly remainingSeconds: number;
  readonly isActive: boolean;
  /** Synchronous check used to block requests before they are started. */
  readonly isBlocked: () => boolean;
  readonly start: (seconds: number) => void;
  readonly clear: () => void;
}

interface CooldownRecord {
  readonly generation: number;
  readonly deadline: number;
}

/**
 * Deadline-based HTTP 429 cooldown.
 *
 * - A deadline timestamp is used, so background-tab timer throttling cannot
 *   shorten or extend the wait.
 * - The record is bound to the current session generation. A new login or
 *   logout invalidates it immediately.
 * - Timers are cleared on unmount and when the cooldown ends.
 */
export function useRateLimitCooldown(): RateLimitCooldown {
  const recordRef = useRef<CooldownRecord>({ generation: -1, deadline: 0 });
  const [remainingSeconds, setRemainingSeconds] = useState(0);

  const computeRemaining = useCallback((): number => {
    const generation = sessionStore.getGeneration();
    const current = recordRef.current;
    if (current.generation !== generation) {
      recordRef.current = { generation, deadline: 0 };
      return 0;
    }
    if (current.deadline <= 0) {
      return 0;
    }
    return Math.max(0, Math.ceil((current.deadline - Date.now()) / 1000));
  }, []);

  const isBlocked = useCallback((): boolean => {
    const generation = sessionStore.getGeneration();
    const current = recordRef.current;
    if (current.generation !== generation) {
      recordRef.current = { generation, deadline: 0 };
      return false;
    }
    return current.deadline > Date.now();
  }, []);

  const start = useCallback((seconds: number): void => {
    const safeSeconds =
      typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0
        ? Math.ceil(seconds)
        : 1;
    recordRef.current = {
      generation: sessionStore.getGeneration(),
      deadline: Date.now() + safeSeconds * 1000,
    };
    setRemainingSeconds(safeSeconds);
  }, []);

  const clear = useCallback((): void => {
    recordRef.current = { generation: sessionStore.getGeneration(), deadline: 0 };
    setRemainingSeconds(0);
  }, []);

  const active = remainingSeconds > 0;

  useEffect(() => {
    if (!active) {
      return;
    }
    const tick = (): void => {
      const next = computeRemaining();
      setRemainingSeconds(next);
    };
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [active, computeRemaining]);

  return {
    remainingSeconds,
    isActive: active,
    isBlocked,
    start,
    clear,
  };
}
