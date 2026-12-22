/**
 * The headings the load runners wait on to call a page ready. A rename in the app must fail a
 * unit test, not a load run: Show Desk's own "Show Desk" heading was removed (MYK9-955) and every
 * operations session then timed out for weeks, read as slowness (MYK9-3352). The test that
 * renders the real component for this one is `SecretaryCockpit.test.tsx`.
 */

/** Show Desk's schedule heading, either wording. */
export const SHOW_DESK_READY_HEADING = /^(Today's|Show) schedule$/;
