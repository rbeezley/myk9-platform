/**
 * MYK9-3920: an agreement the entry form has just recorded, kept in this tab so /cart does not ask
 * for it again. When a class fills at the wizard's Pay, she is sent to /cart, whose lines still
 * carry no entry, so /cart would otherwise ask her to agree a second time, seconds after she did.
 * Owner choice (Richard, 2027-01-01, "Don't ask again"): reuse it when it is the same person, show,
 * wording and dogs. /cart records it again under the same acceptance id, which the server keeps
 * once.
 */
import type { AgreementAcceptance } from './entryAgreementRecord';

/** How long a recorded agreement stands in for a new tick on /cart. */
export const AGREEMENT_CARRY_MS = 30 * 60_000;

export interface RecordedAgreement extends AgreementAcceptance {
  userId: string;
  showId: string;
  dogIds: readonly string[];
  recordedAtMs: number;
}

let recorded: RecordedAgreement | null = null;

/** The entry form calls this once the server has her online agreement. */
export function rememberRecordedAgreement(agreement: RecordedAgreement): void {
  recorded = { ...agreement, dogIds: [...agreement.dogIds] };
}

/**
 * Her recorded agreement when it covers this page: same person, same show, same wording, every
 * dog on it, and recent. Anything else asks again.
 */
export function carriedAgreement(
  userId: string | undefined,
  showId: string | undefined,
  wording: string | undefined,
  dogIds: readonly string[],
  nowMs: number
): AgreementAcceptance | undefined {
  const held = recorded;
  if (!held || !userId || !showId || !wording || dogIds.length === 0) return undefined;
  if (held.userId !== userId || held.showId !== showId || held.agreementText !== wording) {
    return undefined;
  }
  if (nowMs - held.recordedAtMs > AGREEMENT_CARRY_MS || nowMs < held.recordedAtMs) return undefined;
  if (!dogIds.every(id => held.dogIds.includes(id))) return undefined;
  return {
    acceptanceId: held.acceptanceId,
    agreementText: held.agreementText,
    acceptedAt: held.acceptedAt,
  };
}

/** Forgets it: she cleared the box on /cart, so it no longer stands for her answer. */
export function forgetRecordedAgreement(): void {
  recorded = null;
}
