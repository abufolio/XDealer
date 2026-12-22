'use client';

import { useCallback, useRef, useState } from 'react';

import { logout } from '../../lib/api/auth';
import type { ApiClient } from '../../lib/api/client';
import { markLogoutIntent, notifyLogoutFailure } from '../../lib/auth/session-intent';
import { useSession } from '../../providers/SessionProvider';

export interface UseLogoutResult {
  readonly loggingOut: boolean;
  readonly requestLogout: () => void;
}

/**
 * Immediate local logout with a best-effort server revocation request.
 *
 * The request starts before the local session is cleared so the Bearer token
 * reaches the server. Clearing immediately invalidates the session generation,
 * so a pending refresh or retry cannot restore the old session. If the server
 * request fails, the login screen shows the remote-revocation limitation.
 */
export function useLogout(client?: ApiClient): UseLogoutResult {
  const { clearSession } = useSession();
  const [loggingOut, setLoggingOut] = useState(false);
  const inFlightRef = useRef(false);

  const requestLogout = useCallback(() => {
    if (inFlightRef.current) {
      return;
    }
    inFlightRef.current = true;
    setLoggingOut(true);
    markLogoutIntent();

    const options = client !== undefined ? { client } : undefined;
    let request: Promise<void>;
    try {
      request = logout(options);
    } catch {
      request = Promise.reject(new Error('Logout request could not start.'));
    }
    clearSession();

    void request
      .catch(() => {
        notifyLogoutFailure();
      })
      .finally(() => {
        inFlightRef.current = false;
        setLoggingOut(false);
      });
  }, [client, clearSession]);

  return { loggingOut, requestLogout };
}
