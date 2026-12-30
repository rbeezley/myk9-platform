/**
 * The one rule for "can this dog be entered online in this class again?"
 * (MYK9-982). The wizard's class step and the cart reconciliation both read it,
 * so a class the step offers is never one the reconciliation silently removes.
 *
 * Owner decision (2026-10-03): a dog that withdrew (or was pulled) cannot
 * re-enter that class online. A secretary can still add the entry by hand; the
 * staff registration flow does not consult this rule.
 */
import { getEntryStatusKind, isActiveSubmittedEntryStatus } from './entryDisplaySelectors';

/**
 * `entered`: a live entry. `withdrawn`: withdrawn or pulled. `unavailable`: any other ended row.
 * `lapsed`: an offer that ran out, which blocks nothing (MYK9-3749, owner 2026-12-29).
 */
export type ClassReEntryBlock = 'entered' | 'withdrawn' | 'unavailable' | 'lapsed';
/** The verdicts that block, and so have a sentence. */
export type BlockingReEntry = Exclude<ClassReEntryBlock, 'lapsed'>;

export const WITHDRAWN_FROM_CLASS_REASON = 'Withdrawn from this class';
/** MYK9-3798: a declined or moved-out class. Only the secretary can change that. */
const NOT_OPEN_ONLINE_REASON = 'Cannot be entered online again. Ask the show secretary.';
/** What staff read for a row that still holds the class: they are the ones who can act. */
export const HOLDS_CLASS_REASON = 'This dog already has an entry in this class';

const BLOCK_PRECEDENCE: readonly BlockingReEntry[] = ['entered', 'withdrawn', 'unavailable'];

/** Classify one non-deleted entry row against re-entry into its class. */
export function getClassReEntryBlock(
  entryStatus: string | null | undefined,
  checkInStatus?: string | null | undefined
): ClassReEntryBlock {
  const kind = getEntryStatusKind(entryStatus ?? 'submitted');
  if (checkInStatus === 'pulled' || kind === 'withdrawn' || kind === 'scratched') {
    return 'withdrawn';
  }
  if (entryStatus === 'promotion-expired') return 'lapsed';
  return isActiveSubmittedEntryStatus(entryStatus ?? 'submitted', checkInStatus)
    ? 'entered'
    : 'unavailable';
}

/**
 * A wait-list offer that ran out and that the secretary still has to decide on: not one a
 * newer entry replaced (MYK9-3791).
 */
export function isExpiredOfferInReview(entry: {
  rawEntryStatus?: string | null | undefined;
  supersededOffer?: boolean | undefined;
}): boolean {
  return !entry.supersededOffer && getClassReEntryBlock(entry.rawEntryStatus) === 'lapsed';
}

/** A live entry outranks a withdrawn one: the dog was re-added by hand. */
export function strongestClassReEntryBlock(
  blocks: Iterable<ClassReEntryBlock>
): BlockingReEntry | null {
  const seen = new Set(blocks);
  return BLOCK_PRECEDENCE.find(block => seen.has(block)) ?? null;
}

/** The exhibitor-facing sentence for a block that is not a live entry. */
export function classReEntryReason(block: BlockingReEntry): string {
  switch (block) {
    case 'withdrawn':
      return WITHDRAWN_FROM_CLASS_REASON;
    case 'entered':
      return 'Already entered';
    case 'unavailable':
      return NOT_OPEN_ONLINE_REASON;
  }
}
