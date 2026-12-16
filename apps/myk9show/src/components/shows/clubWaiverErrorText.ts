/**
 * The waiver RPCs word their refusals for the person (no permission, bad name or text, a retired
 * or another club's waiver, an edit someone else's newer version overtook), so those are shown as
 * written. Anything else gets the fallback.
 */
const WORDED_CODES = new Set(['42501', '22023', '55000', '40001']);

export function clubWaiverErrorText(error: unknown, fallback: string): string {
  if (error && typeof error === 'object') {
    const { code, message, hint } = error as { code?: unknown; message?: unknown; hint?: unknown };
    if (hint === 'club_waivers_unavailable') {
      return 'Club waivers are not available yet.';
    }
    if (
      typeof code === 'string' &&
      WORDED_CODES.has(code) &&
      typeof message === 'string' &&
      message
    ) {
      return message;
    }
  }
  return fallback;
}
