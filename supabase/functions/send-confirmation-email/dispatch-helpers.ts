// Per-style derivation helpers used by the dispatcher in index.ts.
//
// Field Guide and Gazette each carry one or two
// style-specific fields (showCode, editionLabel)
// that aren't in the shared emailData shape. These helpers derive them
// from the inputs the dispatcher already has in scope.
//
// These mirror the corresponding helpers on the app side
// (apps/myk9show/src/features/<style>/.../*) but Deno can't import from
// workspace packages, so the heuristics are duplicated. Keep them in
// loose visual parity — exact-match is not required since both sides
// derive from the same DB inputs.

const NOISE_WORDS = new Set(['the', 'and', 'of', 'at', 'a', 'an', 'for', 'in', 'on', 'to']);

/** Word-initials extractor used by deriveShowCode. */
export function initialsOf(text: string, maxChars: number): string {
  const tokens = text
    .replace(/[^A-Za-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .filter(t => !NOISE_WORDS.has(t.toLowerCase()));
  if (tokens.length === 0) return '';
  if (tokens.length === 1) return tokens[0].slice(0, maxChars).toUpperCase();
  return tokens
    .map(t => t[0])
    .join('')
    .slice(0, maxChars)
    .toUpperCase();
}

/** Compact ID for Field Guide top strip, e.g. "BCKC.2026.SS". Mirrors
 *  apps/myk9show/src/features/fieldGuide/landing/utils/showCode.ts. */
export function deriveShowCode(
  clubName: string,
  showName: string,
  startDateIso: string | null
): string {
  const club = initialsOf(clubName, 6);
  const show = initialsOf(showName, 2);
  const year = startDateIso
    ? String(new Date(startDateIso).getFullYear())
    : String(new Date().getFullYear());
  const parts = [club, year, show].filter(Boolean);
  return parts.length > 0 ? parts.join('.') : 'TRIAL';
}

/** Gazette edition strip, e.g. "VOL LXXIX · NO 47". Optional — return
 *  null to suppress (per the Gazette README §Open Questions Q5, Outlook
 *  renders the strip poorly). Null until we ship a real edition source. */
export function deriveGazetteEditionLabel(): string | null {
  return null;
}
