'use client';

import { useCallback, useEffect, useState } from 'react';

import { getAuthMe } from '../../lib/api/auth';
import type { ApiClient } from '../../lib/api/client';
import { ApiError, isApiError } from '../../lib/api/errors';
import { sessionStore } from '../../lib/api/session';
import { useSession } from '../../providers/SessionProvider';
import { parseAdminProfile, type AdminProfile } from './types';

export type AdminProfileState =
  | { readonly status: 'idle' }
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly profile: AdminProfile }
  | { readonly status: 'error'; readonly error: ApiError };

export interface UseAdminProfileOptions {
  readonly client?: ApiClient | undefined;
}

export interface UseAdminProfileResult {
  readonly state: AdminProfileState;
  readonly refreshProfile: () => void;
}

function isAbortLike(error: unknown): boolean {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return true;
  }
  return error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError');
}

function normaliseError(error: unknown): ApiError {
  if (isApiError(error)) {
    return error;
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
 */
export function useAdminProfile(options: UseAdminProfileOptions = {}): UseAdminProfileResult {
  const { session } = useSession();
  const [reloadKey, setReloadKey] = useState(0);
  const [state, setState] = useState<AdminProfileState>({ status: 'idle' });
  const accessToken = session.accessToken;
  const generation = session.generation;

  const refreshProfile = useCallback(() => {
    setReloadKey((current) => current + 1);
  }, []);

  useEffect(() => {
    if (accessToken === null) {
      setState({ status: 'idle' });
      return;
    }

    const controller = new AbortController();
    let active = true;
    setState({ status: 'loading' });

    const run = async (): Promise<void> => {
      try {
        const data = await getAuthMe({
          ...(options.client !== undefined ? { client: options.client } : {}),
          signal: controller.signal,
        });
        if (!active || controller.signal.aborted) {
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
          });
          return;
        }
        setState({ status: 'ready', profile });
      } catch (error) {
        if (!active || controller.signal.aborted || isAbortLike(error)) {
          return;
        }
        if (sessionStore.getGeneration() !== generation) {
          return;
        }
        setState({ status: 'error', error: normaliseError(error) });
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
    const handleFocus = (): void => refreshProfile();
    const handleVisibility = (): void => {
      if (document.visibilityState === 'visible') {
        refreshProfile();
      }
    };
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [accessToken, refreshProfile]);

  return { state, refreshProfile };
}
