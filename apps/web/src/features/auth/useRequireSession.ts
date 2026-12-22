'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';

import { validateReturnPath } from '../../lib/auth/return-path';
import { consumeLogoutIntent } from '../../lib/auth/session-intent';
import { useSession } from '../../providers/SessionProvider';

/**
 * Client-side route guard for presentation only.
 *
 * It redirects logged-out visitors to /login with a validated local return
 * path. It is not an authorization layer: the API remains authoritative.
 */
export function useRequireSession(returnTo: string): boolean {
  const { session } = useSession();
  const router = useRouter();
  const hadSessionRef = useRef(session.accessToken !== null);
  const redirectedRef = useRef(false);

  useEffect(() => {
    if (session.accessToken !== null) {
      hadSessionRef.current = true;
      redirectedRef.current = false;
    }
  }, [session.accessToken]);

  useEffect(() => {
    if (session.accessToken !== null || redirectedRef.current) {
      return;
    }
    redirectedRef.current = true;

    const logoutIntent = consumeLogoutIntent();
    const reason = logoutIntent ? 'logged-out' : hadSessionRef.current ? 'session-expired' : null;
    const params = new URLSearchParams();
    const safeReturn = validateReturnPath(returnTo);
    if (safeReturn !== null) {
      params.set('returnTo', safeReturn);
    }
    if (reason !== null) {
      params.set('reason', reason);
    }
    const query = params.toString();
    router.replace(query === '' ? '/login' : `/login?${query}`);
  }, [router, returnTo, session.accessToken]);

  return session.accessToken !== null;
}
