/**
 * Trusted clock used by authentication and authorization checks.
 *
 * Expiry decisions use one injected source so tests can control time without
 * patching global timers. Production uses system time until a database-clock
 * requirement is approved.
 */
export const CLOCK = Symbol('xdealer.clock');

export type Clock = () => Date;

export const systemClock: Clock = () => new Date();
