/** MYK9-3040: what the wizard remembers about a premium it filled itself from. */
import type { ShowDraft } from '@/store/wizardStore';

export type PremiumStep = 'fees' | 'judges' | 'classes';

export type PremiumShowKey =
  | 'name'
  | 'location'
  | 'preEntryFee'
  | 'dayOfShowFee'
  | 'juniorHandlerFee'
  | 'startDate'
  | 'endDate'
  | 'entryOpenDate'
  | 'entryCloseDate';

export interface PremiumFilled {
  key: PremiumShowKey;
  label: string;
  /** What was written into the form, so Remove can tell whether she has changed it since. */
  value: ShowDraft[PremiumShowKey];
  shown: string;
  quote: string;
  page: number;
}

interface PremiumNote {
  text: string;
  page: number;
}

export interface PremiumImport {
  fileName: string;
  filled: PremiumFilled[];
  previousOrganization: string;
  feeNotes: PremiumNote[];
  judges: Array<{ name: string; page: number; judgeId?: string | undefined }>;
  officials: Array<{ name: string; role: string; page: number }>;
  addedClassCount: number;
  unmatchedClasses: PremiumNote[];
  /** The trials added, as added: one she has touched since is hers and Remove keeps it. */
  trialSnapshots: Record<string, string>;
  notes: string[];
  needs: PremiumStep[];
  confirmed: PremiumStep[];
}
