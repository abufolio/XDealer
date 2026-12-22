/**
 * In-memory UI intent flags for session transitions.
 *
 * These values help the route guard choose the right login notice and let the
 * login screen report a failed server-side logout. They are not session state
 * and are never persisted.
 */

let logoutIntent = false;
let logoutFailure = false;
const logoutFailureListeners = new Set<() => void>();

export function markLogoutIntent(): void {
  logoutIntent = true;
}

export function consumeLogoutIntent(): boolean {
  const value = logoutIntent;
  logoutIntent = false;
  return value;
}

export function clearLogoutIntent(): void {
  logoutIntent = false;
}

function emitLogoutFailure(): void {
  for (const listener of [...logoutFailureListeners]) {
    listener();
  }
}

export function notifyLogoutFailure(): void {
  logoutFailure = true;
  emitLogoutFailure();
}

export function clearLogoutFailure(): void {
  if (!logoutFailure) {
    return;
  }
  logoutFailure = false;
  emitLogoutFailure();
}

export function getLogoutFailureSnapshot(): boolean {
  return logoutFailure;
}

export function subscribeLogoutFailure(listener: () => void): () => void {
  logoutFailureListeners.add(listener);
  return () => {
    logoutFailureListeners.delete(listener);
  };
}
