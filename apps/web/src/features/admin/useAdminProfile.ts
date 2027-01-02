'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { getAuthMe } from '../../lib/api/auth';
import type { ApiClient } from '../../lib/api/client';
import { ApiError, isApiError } from '../../lib/api/errors';
import { sessionStore } from '../../lib/api/session';
import { useSession } from '../../providers/SessionProvider';
import { parseAdminProfile, type AdminProfile } from './types';

export type AdminProfileState =
  | { readonly status: 'idle'; readonly generation: number }
  | { readonly status: 'loading'; readonly generation: number }
  | { readonly status: 'ready'; readonly profile: AdminProfile; readonly generation: number }
  | { readonly status: 'error'; readonly error: ApiError; readonly generation: number };

export interface UseAdminProfileOptions {
  readonly client?: ApiClient | undefined;
}

export interface UseAdminProfileResult {
  readonly state: AdminProfileState;
  readonly refreshProfile: () => void;
  readonly refreshProfileOnForbidden: () => void;
}

function isDeliberateCancellation(active: boolean, signal: AbortSignal): boolean {
  return !active || signal.aborted;
}

function normaliseError(error: unknown): ApiError {
  if (isApiError(error)) {
    return error;
  }
  if (error instanceof Error && error.name === 'TimeoutError') {
    return new ApiError({
      status: 0,
      code: 'NETWORK_ERROR',
      serverMessage: 'The admin profile request timed out.',
    });
  }
  return new ApiError({
    status: 0,
    code: 'INVALID_RESPONSE',
    serverMessage: 'The admin profile could not be loaded.',
  });
}

/**
 * Load effective admin capabilities from `GET /auth/me`.
 *
 * Safety properties:
 * - Only the session generation that started a request can write its result.
 * - In-flight requests are aborted on session change, refresh, or unmount.
 * - A late success or failure never overwrites a newer session.
 * - Failed or malformed responses fail closed and expose a retry action.
 * - Focus/visibility refresh removes revoked capabilities without a reload.
 * - A previous session's resolved profile is never rendered while the next
 *   session is resolving.
 * - Genuine request timeouts surface as a recoverable error; deliberate
 *   cancellation (unmount, supersession, abort) is ignored.
 */
export function useAdminProfile(options: UseAdminProfileOptions = {}): UseAdminProfileResult {
  const { session } = useSession();
  const [reloadKey, setReloadKey] = useState(0);
  const [state, setState] = useState<AdminProfileState>({ status: 'idle', generation: 0 });
  const accessToken = session.accessToken;
  const generation = session.generation;

  const forbiddenRefreshRef = useRef<{ generation: number; count: number }>({
    generation: -1,
    count: 0,
  });

  const refreshProfile = useCallback(() => {
    setState((current) => ({ ...current, status: 'loading', generation }));
    setReloadKey((current) => current + 1);
  }, [generation]);

  // Bounded 403-triggered refresh: at most one automatic profile refresh per
  // session generation. The counter resets only on a new session or a
  // user-initiated lifecycle refresh (focus/visibility). This prevents an
  // unchanged /auth/me that still returns dealer:read from looping forever.
  const refreshProfileOnForbidden = useCallback(() => {
    if (forbiddenRefreshRef.current.generation !== generation) {
      forbiddenRefreshRef.current = { generation, count: 0 };
    }
    if (forbiddenRefreshRef.current.count >= 1) {
      return;
    }
    forbiddenRefreshRef.current.count += 1;
    refreshProfile();
  }, [generation, refreshProfile]);

  // Derive the effective state so a stale generation never renders privileged
  // content: while the next session resolves, the UI shows loading.
  const effectiveState: AdminProfileState =
    state.generation === generation
      ? state
      : { status: 'loading', generation };

  useEffect(() => {
    if (accessToken === null) {
      setState({ status: 'idle', generation });
      return;
    }

    const controller = new AbortController();
    let active = true;
    setState({ status: 'loading', generation });

    const run = async (): Promise<void> => {
      try {
        const data = await getAuthMe({
          ...(options.client !== undefined ? { client: options.client } : {}),
          signal: controller.signal,
        });
        if (isDeliberateCancellation(active, controller.signal)) {
          return;
        }
        if (sessionStore.getGeneration() !== generation) {
          return;
        }
        const profile = parseAdminProfile(data);
        if (profile === null) {
          setState({
            status: 'error',
            error: new ApiError({
              status: 200,
              code: 'INVALID_RESPONSE',
              serverMessage: 'The server returned an invalid admin profile response.',
            }),
            generation,
          });
          return;
        }
        setState({ status: 'ready', profile, generation });
      } catch (error) {
        if (isDeliberateCancellation(active, controller.signal)) {
          return;
        }
        if (sessionStore.getGeneration() !== generation) {
          return;
        }
        setState({ status: 'error', error: normaliseError(error), generation });
      }
    };

    void run();

    return () => {
      active = false;
      controller.abort();
    };
  }, [accessToken, generation, reloadKey, options.client]);

  useEffect(() => {
    if (accessToken === null) {
      return;
    }
    const handleFocus = (): void => {
      forbiddenRefreshRef.current = { generation, count: 0 };
      refreshProfile();
    };
    const handleVisibility = (): void => {
      if (document.visibilityState === 'visible') {
        forbiddenRefreshRef.current = { generation, count: 0 };
        refreshProfile();
      }
    };
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [accessToken, generation, refreshProfile]);

  return { state: effectiveState, refreshProfile, refreshProfileOnForbidden };
}
