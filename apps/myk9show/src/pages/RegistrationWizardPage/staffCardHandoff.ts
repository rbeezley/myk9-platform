import type { DeskFormOutcome } from '@/features/registration/deskFormDue';
import type { EntrySubmissionOutcome } from '@/services/database/entries';
import type { EntryPaymentLinkResult } from '@/components/entries/management/requestEntryPaymentLink';

/** Where Stripe's card page returns the secretary: the show's entry forms. */
export function staffCardReturnUrl(origin: string, showId: string): string {
  return `${origin}/shows/${encodeURIComponent(showId)}/entries`;
}

/** The entries a staff card pays for: the ones this submission created. */
export function staffCardEntries(created: readonly EntrySubmissionOutcome[] | undefined): {
  entryIds: string[];
  feeCents: number;
} {
  const entries = (created ?? []).filter(o => !!o.entryId);
  return {
    entryIds: entries.map(o => o.entryId!),
    feeCents: entries.reduce((sum, o) => sum + Math.max(0, o.feeCents), 0),
  };
}

/** MYK9-2931: a staff card entry just filed, which the receipt's card panel takes payment for. */
export interface StaffCardRequest {
  /** The owner's entry form (enrollment) the entries were filed on. */
  formId: string;
  /** The dog's owner, whose form balance is read before the card page opens. */
  ownerId: string;
  created: readonly EntrySubmissionOutcome[];
}

export type StaffCardHandoff =
  | { kind: 'redirecting' }
  /** Nothing was created, or nothing is payable: no card page. */
  | { kind: 'nothingDue' }
  /** The form's balance does not cover these entries in full, or could not be read. */
  | { kind: 'notOpened'; outcome: DeskFormOutcome }
  | { kind: 'failed'; message: string };

interface StaffCardHandoffInput {
  showId: string;
  formId: string;
  created: readonly EntrySubmissionOutcome[] | undefined;
  origin: string;
  readFormDueCents: () => Promise<number>;
  requestLink: (input: {
    entryIds: string[];
    successUrl: string;
    cancelUrl: string;
  }) => Promise<EntryPaymentLinkResult>;
  goTo: (url: string) => void;
}

/**
 * MYK9-2931 (owner decision 2026-12-11: "as frictionless as possible and as consistent with the
 * exhibitor as possible"): after the secretary's one press saves the entry, the receipt's card
 * panel calls this at once and goes to Stripe's card page for exactly the entries it created, in
 * this tab, as an exhibitor's Pay does. It is the ONLY caller (its retry included), so every
 * opening passes the balance check below (agy, PR 5115 round 2).
 *
 * The card page charges each entry's full fee. So it opens only when the entry form, as the server
 * reads it after the save, still owes at least those fees: money the form already held may have
 * covered some of them, and charging the full fee then would take more than is owed (Codex, PR
 * 5115 round 2). Otherwise she is told what the form still owes, with a link to it, where the
 * rest is taken. A balance that cannot be read never opens the card page.
 */
export async function handOffStaffCard({
  showId,
  formId,
  created,
  origin,
  readFormDueCents,
  requestLink,
  goTo,
}: StaffCardHandoffInput): Promise<StaffCardHandoff> {
  const { entryIds, feeCents } = staffCardEntries(created);
  if (entryIds.length === 0 || feeCents <= 0) return { kind: 'nothingDue' };

  let dueCents: number;
  try {
    dueCents = await readFormDueCents();
  } catch (error) {
    console.error('Reading what the entry form owes before the card page failed:', error);
    return { kind: 'notOpened', outcome: { formId, owedCents: null, cardNotOpened: true } };
  }
  if (dueCents < feeCents) {
    return {
      kind: 'notOpened',
      outcome: { formId, owedCents: Math.max(0, dueCents), cardNotOpened: true },
    };
  }

  const back = staffCardReturnUrl(origin, showId);
  const link = await requestLink({ entryIds, successUrl: back, cancelUrl: back });
  if (!link.ok) return { kind: 'failed', message: link.message };
  goTo(link.url);
  return { kind: 'redirecting' };
}
