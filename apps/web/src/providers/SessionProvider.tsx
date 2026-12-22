'use client';

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import {
  sessionStore,
  type SessionSnapshot,
  type SessionTokens,
} from '../lib/api/session';

export interface SessionContextValue {
  readonly session: SessionSnapshot;
  /** Establish a new memory-only session. Reload clears it. */
  readonly establishSession: (tokens: SessionTokens) => void;
  readonly clearSession: () => void;
}

const SessionContext = createContext<SessionContextValue | null>(null);

/**
 * React binding for the memory-only session store.
 *
 * This provider intentionally does not persist tokens. It only exposes the
 * shared snapshot and the two session transitions needed by future screens.
 */
export function SessionProvider({ children }: Readonly<{ children: ReactNode }>) {
  const session = useSyncExternalStore(
    sessionStore.subscribe,
    sessionStore.getSnapshot,
    sessionStore.getSnapshot,
  );
  const establishSession = useCallback((tokens: SessionTokens) => {
    sessionStore.establish(tokens);
  }, []);
  const clearSession = useCallback(() => {
    sessionStore.clear();
  }, []);

  const value = useMemo<SessionContextValue>(
    () => ({ session, establishSession, clearSession }),
    [session, establishSession, clearSession],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const value = useContext(SessionContext);
  if (value === null) {
    throw new Error('useSession must be used inside SessionProvider.');
  }
  return value;
}
