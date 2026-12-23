// Per-style derivation helpers used by the dispatcher in index.ts.
//
// Gazette carries a style-specific field (editionLabel)
// that isn't in the shared emailData shape. This helper derives it
// from the inputs the dispatcher already has in scope.
//
// These mirror the corresponding helpers on the app side
// (apps/myk9show/src/features/<style>/.../*) but Deno can't import from
// workspace packages, so the heuristics are duplicated. Keep them in
// loose visual parity — exact-match is not required since both sides
// derive from the same DB inputs.

/** Gazette edition strip, e.g. "VOL LXXIX · NO 47". Optional — return
 *  null to suppress (per the Gazette README §Open Questions Q5, Outlook
 *  renders the strip poorly). Null until we ship a real edition source. */
export function deriveGazetteEditionLabel(): string | null {
  return null;
}
