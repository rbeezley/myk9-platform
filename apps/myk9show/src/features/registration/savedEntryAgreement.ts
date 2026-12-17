/**
 * A device copy of each registry's entry agreement (MYK9-3137).
 *
 * The agreement is an online-only read, and the wizard will not let anyone
 * continue until it has been answered. A secretary taking a late entry at a
 * venue with no internet could therefore never finish. Every online read
 * leaves the agreement text behind here, and the offline read serves it.
 *
 * Agreement text is public to every signed-in user, so the copy is keyed by
 * registry only. `text: null` is a real answer ("this registry has no
 * agreement configured") and is kept too; a registry never read online has no
 * copy, and the wizard keeps blocking. Never use it while the server answers:
 * the server's text always wins and replaces the copy.
 */
const KEY_PREFIX = 'myk9.entryAgreement.v1:';

export interface SavedEntryAgreement {
  organization: string;
  agreement_text: string;
}

function keyFor(organization: string): string {
  return `${KEY_PREFIX}${organization}`;
}

/** Keep the server's answer for this registry. Best effort: a full or blocked store changes nothing. */
export function saveEntryAgreement(
  organization: string,
  agreement: SavedEntryAgreement | null
): void {
  if (typeof window === 'undefined' || !organization) return;
  try {
    window.localStorage.setItem(
      keyFor(organization),
      JSON.stringify({ text: agreement?.agreement_text ?? null })
    );
  } catch {
    // Storage full or blocked: the next offline read has no copy and blocks, as before.
  }
}

/**
 * The saved answer for this registry: `undefined` when none was ever saved,
 * `null` when the registry has no agreement, otherwise the saved text.
 */
export function readSavedEntryAgreement(
  organization: string
): SavedEntryAgreement | null | undefined {
  if (typeof window === 'undefined' || !organization) return undefined;
  try {
    const raw = window.localStorage.getItem(keyFor(organization));
    if (raw === null) return undefined;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !('text' in parsed)) return undefined;
    const { text } = parsed as { text: unknown };
    if (text === null) return null;
    if (typeof text === 'string' && text.length > 0) {
      return { organization, agreement_text: text };
    }
    return undefined;
  } catch {
    return undefined;
  }
}
