/**
 * How the new show accepts entries and whether it takes a waitlist, chosen on the wizard's Limits
 * step (MYK9-3185). Written to the show after it saves; Edit show > Waitlist & draw changes it later.
 */
export interface WizardEntryAcceptance {
  entryMethod: 'first_received' | 'random_draw';
  allowWaitlists: boolean;
  /** Most dogs the show's waitlist holds; null = no limit. */
  waitlistLimit: number | null;
}

/** What a show has when nothing is chosen: the database defaults, so an untouched step writes nothing. */
export const DEFAULT_ENTRY_ACCEPTANCE: WizardEntryAcceptance = {
  entryMethod: 'first_received',
  allowWaitlists: false,
  waitlistLimit: null,
};

export const isDefaultEntryAcceptance = (value: WizardEntryAcceptance | undefined): boolean =>
  !value ||
  (value.entryMethod === DEFAULT_ENTRY_ACCEPTANCE.entryMethod &&
    value.allowWaitlists === DEFAULT_ENTRY_ACCEPTANCE.allowWaitlists &&
    // A size typed and then abandoned by turning waitlists off is not a choice.
    (!value.allowWaitlists || value.waitlistLimit === DEFAULT_ENTRY_ACCEPTANCE.waitlistLimit));
