/**
 * MYK9-3705 — a scanned judge QR opens `/at-show#code=<code>`. The code is after `#` so no
 * server or log ever receives it, and it leaves the address bar here, before Sentry, analytics
 * or the router can read it. It waits in session storage (the MYK9-3677 handoff) for the
 * sign-in page. start.ts calls this first: keep this module free of app imports.
 */
import { stashPasscodeForSignOut } from '../pages/passcodeHandoff';

const AT_SHOW = /^\/at-show\/?$/i;
const CODE_HASH = /^#code=([^&]*)/i;
const CODE = /^[a-z0-9]{5}$/i;

export function captureScannedJoinCode(win: Window = window): void {
  if (!AT_SHOW.test(win.location.pathname)) return;
  const match = CODE_HASH.exec(win.location.hash);
  if (!match) return;
  win.history.replaceState(win.history.state, '', win.location.pathname + win.location.search);
  if (CODE.test(match[1])) stashPasscodeForSignOut(match[1]);
}
