// Session lifetimes (03 §1, 05 §7): phones are shared, so sessions end on their own.

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export const SESSION_MAX_AGE_MS = 30 * DAY_MS;
export const SESSION_IDLE_MS = 7 * DAY_MS;
/** 「覚えていること」 needs a sign-in this recent; otherwise a one-tap re-sign-in. */
export const RECENT_SIGN_IN_MS = DAY_MS;
/** A new identity's pending sign-up: long enough to read the consent screen, no longer. */
export const PENDING_SIGN_UP_MS = 10 * 60 * 1000;
/** An account unused for a year is deleted (D3). */
export const INACTIVE_ACCOUNT_MS = 365 * DAY_MS;
/** Use is recorded at most this often, so reading a page doesn't write to the database each time. */
export const TOUCH_EVERY_MS = 5 * 60 * 1000;

export interface SessionTimes {
  createdAt: Date;
  lastSeenAt: Date;
}

export function sessionIsLive(session: SessionTimes, now: Date): boolean {
  const at = now.getTime();
  return (
    at - session.createdAt.getTime() < SESSION_MAX_AGE_MS &&
    at - session.lastSeenAt.getTime() < SESSION_IDLE_MS
  );
}

export function signedInRecently(session: { authenticatedAt: Date }, now: Date): boolean {
  return now.getTime() - session.authenticatedAt.getTime() < RECENT_SIGN_IN_MS;
}

export function sessionNeedsTouch(session: SessionTimes, now: Date): boolean {
  return now.getTime() - session.lastSeenAt.getTime() >= TOUCH_EVERY_MS;
}
