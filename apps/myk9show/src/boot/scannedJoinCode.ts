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

export function captureScannedJoinCode(win: Window = window): boolean {
  if (!AT_SHOW.test(win.location.pathname)) return false;
  const match = CODE_HASH.exec(win.location.hash);
  if (!match) return false;
  win.history.replaceState(win.history.state, '', win.location.pathname + win.location.search);
  if (!CODE.test(match[1])) return false;
  stashPasscodeForSignOut(match[1]);
  return true;
}

/**
 * A second scan can land in the tab that is already open, which changes only the `#` and loads
 * nothing. Take the code before any later listener sees the address, then load the page again so
 * the sign-in reads it. Returns a function that stops watching.
 */
export function watchForScannedJoinCode(
  win: Window = window,
  reload: () => void = () => win.location.reload()
): () => void {
  const onPop = (event: Event) => {
    if (!captureScannedJoinCode(win)) return;
    event.stopImmediatePropagation();
    reload();
  };
  win.addEventListener('popstate', onPop);
  return () => win.removeEventListener('popstate', onPop);
}
