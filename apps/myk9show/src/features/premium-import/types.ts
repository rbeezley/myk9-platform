/** MYK9-3040: what the wizard remembers about a premium it filled itself from. */
import type { ShowDraft, WizardState } from '@/store/wizardStore';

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
  /** The draft value as filled; the field's tag goes once she changes it. */
  value: string;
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
  /** The organization taken from the premium (scent work, and no classes in the draft yet). */
  organization?: string | undefined;
  /** The draft as it was before the upload, for Undo (offered only while still on Basics). */
  before: {
    show: ShowDraft;
    trials: WizardState['trials'];
    seededTrialIds: string[] | null | undefined;
    suggestedShowName: string | null;
  };
  feeNotes: PremiumNote[];
  judges: Array<{ name: string; page: number; judgeId?: string | undefined }>;
  officials: Array<{ name: string; role: string; page: number }>;
  /** Where each added class was read, keyed by trial id and the wizard's class identity. */
  classEvidence: Record<string, { text: string; page: number }>;
  repeatedClasses: PremiumNote[];
  unmatchedClasses: PremiumNote[];
  notes: string[];
  needs: PremiumStep[];
  confirmed: PremiumStep[];
}
