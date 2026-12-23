import type { ClassShowDayDraft } from './classShowDayDraft';
import type { SecretaryCockpitClass } from './secretaryCockpitTypes';

/**
 * Where a class is scored, in the words the Show Desk uses (MYK9-1971). One source for the class
 * switch and the judge-level choice, so the two never drift apart.
 */
const inWords = (onPaper: boolean) => (onPaper ? 'on paper' : 'on a phone');

export const SCORING_COPY = {
  paper: 'On paper',
  phone: 'On a phone',
  /** A finished class reads as a sentence, not as a button. */
  donePaper: 'Scored on paper',
  donePhone: 'Scored on a phone',
  fieldLabel: 'Scoring',
  groupTitle: 'How this class is scored',
  showDefault: (usual: 'paper' | 'phone') => `Show default: ${inWords(usual === 'paper')}.`,
  judgeAll: (count: number, judgeName: string, onPaper: boolean | null) =>
    `Score all ${count} of ${judgeName}'s unfinished classes ${
      onPaper === null ? 'the same way' : inWords(onPaper)
    }`,
  judgeNow: (count: number, way: 'paper' | 'phone') =>
    `All ${count} are ${inWords(way === 'paper')} now.`,
  judgeMixed: (paper: number, phone: number) =>
    `Now ${paper} ${paper === 1 ? 'is' : 'are'} on paper and ${phone} on a phone.`,
  judgeOnSave: (count: number) => `All ${count}, on every day of this show, change when you save.`,
  judgeSkipped: (count: number) =>
    `${count === 1 ? '1 finished or cancelled class does' : `${count} finished or cancelled classes do`} not change.`,
  failed: 'Scoring could not be switched. Try again.',
} as const;

/** The show's usual way, or null while the show's switch is not known. */
export function showUsualWay(
  showUsesDeviceScoring: boolean | null | undefined
): 'paper' | 'phone' | null {
  if (showUsesDeviceScoring == null) return null;
  return showUsesDeviceScoring ? 'phone' : 'paper';
}

/**
 * The one rule for a class: its own choice, else the show's device-scoring switch. Mirrors
 * `resolveClaim` in ringside's runQueue and the server (`coalesce(scores_on_paper, NOT
 * uses_device_scoring)`). `null` is unknown (the class follows a show whose switch has not
 * loaded): never read as a phone, so the panel shows neither choice pressed.
 */
export function isClassOnPaper(
  scoresOnPaper: boolean | null | undefined,
  showUsesDeviceScoring: boolean | null | undefined
): boolean | null {
  if (scoresOnPaper != null) return scoresOnPaper;
  const usual = showUsualWay(showUsesDeviceScoring);
  return usual === null ? null : usual === 'paper';
}

/** A class that is over or off keeps how it was scored; the switch is not offered on it. */
export function canSwitchScoring(lifecycle: SecretaryCockpitClass['lifecycle']): boolean {
  return lifecycle !== 'complete' && lifecycle !== 'cancelled';
}

export type JudgeScoringState = 'paper' | 'phone' | 'mixed' | 'unknown';

export interface JudgeScoringModel {
  /** The judge's classes the choice applies to (not complete, not cancelled), across the whole show. */
  targets: SecretaryCockpitClass[];
  /** The judge's classes the choice leaves alone. */
  skipped: number;
  paperCount: number;
  phoneCount: number;
  state: JudgeScoringState | null;
}

/** The judge's classes in this show and how they are scored now; `state` is null with none to switch. */
export function judgeScoringModel(
  classes: readonly SecretaryCockpitClass[],
  judgeId: string,
  showUsesDeviceScoring: boolean | null | undefined
): JudgeScoringModel {
  const theirs = classes.filter(cls => cls.judgeId === judgeId);
  const targets = theirs.filter(cls => canSwitchScoring(cls.lifecycle));
  const skipped = theirs.length - targets.length;
  const ways = targets.map(cls => isClassOnPaper(cls.scoresOnPaper, showUsesDeviceScoring));
  const paperCount = ways.filter(way => way === true).length;
  const phoneCount = ways.filter(way => way === false).length;
  if (targets.length === 0) return { targets, skipped, paperCount, phoneCount, state: null };
  const state: JudgeScoringState =
    paperCount > 0 && phoneCount > 0
      ? 'mixed'
      : paperCount + phoneCount < targets.length
        ? 'unknown'
        : paperCount > 0
          ? 'paper'
          : 'phone';
  return { targets, skipped, paperCount, phoneCount, state };
}

export type ScoringPicks = Pick<ClassShowDayDraft, 'classOnPaper' | 'judgeOnPaper'>;

/**
 * The one rule for what Save may write: only what a control on screen stands for (MYK9-2856). A
 * class that can no longer be switched has no buttons, so it keeps neither pick. A box that is not
 * offered drops its choice, and this class keeps its own.
 */
export function scoringOnScreen(
  { classOnPaper, judgeOnPaper }: ScoringPicks,
  shown: { switchable: boolean; boxOffered: boolean; stored: boolean | null }
): ScoringPicks {
  if (!shown.switchable) return { classOnPaper: undefined, judgeOnPaper: undefined };
  if (shown.boxOffered || judgeOnPaper === undefined) return { classOnPaper, judgeOnPaper };
  const kept = classOnPaper ?? judgeOnPaper;
  return { classOnPaper: kept === shown.stored ? undefined : kept, judgeOnPaper: undefined };
}
