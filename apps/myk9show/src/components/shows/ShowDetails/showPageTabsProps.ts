import type { PrimaryTabDef } from '@/components/common/PrimaryTabs';
import type { ClassInfo } from '@/components/shows/tabs/ClassesTab';
import type { TrialStats } from '@/components/shows/tabs/trialStats';
import type { Show } from '@/types/show-types';
import type { Trial } from '@/components/trials/types/trial.types';
import type { ShowJudgeAssignment } from '@/types/judge-types';
import type { ClassListReadState } from '@/pages/ShowDetailsPage.entryInventory';
import type {
  SubmittedEntryDbRow,
  SubmittedEntryReadState,
} from '@/features/exhibitor-entry/submittedEntryProjection';

/** What the show page hands its tab body: the exhibitor view and the management shell's `<Outlet context>`. */
export interface ShowPageTabsProps {
  show: Show;
  /** Tab definitions (computed by the router; encodes which tabs this audience sees). */
  tabs: PrimaryTabDef[];
  activeTab: string;
  onTabChange: (tab: string) => void;
  canManageShow: boolean;
  isAuthenticated: boolean;
  hasUserEntries: boolean;
  judges: ShowJudgeAssignment[];
  /** Effective classes — store-derived when warm, anon public reshape when cold. */
  classes: ClassInfo[];
  /** Effective trials — store rows when warm, anon public rows when cold. */
  trials: Trial[];
  trialStats: Record<string, TrialStats>;
  /** Whether an empty `classes` means "none": only `'ready'` does (MYK9-3429). */
  classListReadState?: ClassListReadState;
  entryDataState?: 'ready' | 'loading' | 'error';
  onRetryEntryData?: (() => void) | undefined;
  exhibitorEntryRows?: readonly SubmittedEntryDbRow[];
  exhibitorEntryDataState?: SubmittedEntryReadState;
  /** Manager Details tab only: the catalog entry count, `null` while unavailable (no false zero). */
  managerEntryCount?: number | null;
}
