/** The sections of the one-page Edit class (MYK9-3659). */
export type ClassSection = 'showday' | 'scoring' | 'entries';

const at = (section: ClassSection, targetId: string) => ({ section, targetId });

/** Where each field of the one-page form sits, for the failed-Save jump (MYK9-931, H4). */
const FIELD_LOCATION: Record<string, ReturnType<typeof at>> = {
  status: at('showday', 'trialStatus'),
  judgeId: at('showday', 'judgeId'),
  ring: at('showday', 'classRing'),
  estimatedJudgingTime: at('showday', 'estimatedJudgingTime'),
  maxEntries: at('entries', 'maxEntries'),
  allowsWaitlist: at('entries', 'allowsWaitlist'),
  entryFee: at('entries', 'classEntryFee'),
};

export const locateSimpleClassField = (field: string) => FIELD_LOCATION[field];
