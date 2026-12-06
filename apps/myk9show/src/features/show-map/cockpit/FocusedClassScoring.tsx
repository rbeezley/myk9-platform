import { Button } from '@/components/ui/button';
import {
  SCORING_COPY,
  isClassOnPaper,
  showUsualWay,
  type JudgeScoringModel,
} from './classScoringModel';

/** Long labels ("... (the show's usual way)") wrap on a 375px phone; min-h-11 keeps the 44px target. */
const SCORING_BUTTON_CLASS = 'h-auto min-h-11 whitespace-normal text-left';

/** Two one-tap choices, the current one pressed. Both are 44px targets. */
function ScoringChoice({
  label,
  paper,
  phone,
  usualWay,
  onChoose,
}: {
  label: string;
  /** Whether the paper / phone choice is the current state; neither while that is unknown. */
  paper: boolean;
  phone: boolean;
  /** Which choice is only the show's usual way, not the class's own: it says so. */
  usualWay?: 'paper' | 'phone' | null;
  onChoose: (onPaper: boolean) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      <Button
        type="button"
        variant={paper ? 'default' : 'outline'}
        aria-pressed={paper}
        className={SCORING_BUTTON_CLASS}
        onClick={() => onChoose(true)}
      >
        {SCORING_COPY.paper}
        {paper && usualWay === 'paper' && ` ${SCORING_COPY.usualWay}`}
      </Button>
      <Button
        type="button"
        variant={phone ? 'default' : 'outline'}
        aria-pressed={phone}
        className={SCORING_BUTTON_CLASS}
        onClick={() => onChoose(false)}
      >
        {SCORING_COPY.phone}
        {phone && usualWay === 'phone' && ` ${SCORING_COPY.usualWay}`}
      </Button>
    </div>
  );
}

/**
 * The Edit class dialog's scoring switch (MYK9-1971): two choices, the pick a draft that Save
 * Changes writes (MYK9-2805) to the class's own `scores_on_paper` through the replicated classes
 * table. The class's claim state follows on this device at once and on others after sync. While the
 * show's switch is unknown and the class has no choice of its own, neither button is pressed; both
 * still draft. `pick` undefined is nothing drafted.
 */
export function ClassScoringSwitch({
  className,
  scoresOnPaper,
  showUsesDeviceScoring,
  pick,
  inherited,
  onPick,
}: {
  className: string;
  scoresOnPaper: boolean | null | undefined;
  showUsesDeviceScoring: boolean | null | undefined;
  pick: boolean | undefined;
  /** The judge's drafted choice, which reaches this class too until the class gets one of its own. */
  inherited?: boolean | undefined;
  onPick: (onPaper: boolean | undefined) => void;
}) {
  const stored = isClassOnPaper(scoresOnPaper, showUsesDeviceScoring);
  const base = inherited ?? stored;
  const onPaper = pick ?? base;
  return (
    <ScoringChoice
      label={`${SCORING_COPY.fieldLabel} for ${className}`}
      paper={onPaper === true}
      phone={onPaper === false}
      usualWay={
        pick === undefined && scoresOnPaper == null ? showUsualWay(showUsesDeviceScoring) : null
      }
      // Back to what is stored is no change at all.
      onChoose={next => onPick(next === base ? undefined : next)}
    />
  );
}

/**
 * Where the secretary assigns a judge (the class panel's Judge field), one choice for every class
 * that judge has in the show, on every day (MYK9-1971). Saving it writes each class's
 * `scores_on_paper`; nothing is stored on the judge, so a class assigned later is scored the
 * show's usual way, and the hint says so. The pick is a draft until Save Changes (MYK9-2805).
 */
export function JudgeScoringChoice({
  judgeName,
  model,
  showUsesDeviceScoring,
  pick,
  onPick,
}: {
  judgeName: string;
  model: JudgeScoringModel;
  showUsesDeviceScoring: boolean | null | undefined;
  pick: boolean | undefined;
  onPick: (onPaper: boolean | undefined) => void;
}) {
  const { state, targets, skipped, paperCount, phoneCount } = model;
  const shown = pick === undefined ? state : pick ? 'paper' : 'phone';
  return (
    <div className="mt-2 space-y-1">
      <ScoringChoice
        label={SCORING_COPY.judgeGroupLabel(judgeName)}
        paper={shown === 'paper'}
        phone={shown === 'phone'}
        onChoose={next => onPick(state === (next ? 'paper' : 'phone') ? undefined : next)}
      />
      <p className="text-xs text-muted-foreground">
        {SCORING_COPY.judgeReach(targets.length, judgeName)}
        {state === 'mixed' && ` ${SCORING_COPY.judgeMixed(paperCount, phoneCount)}`}
        {skipped > 0 && ` ${SCORING_COPY.judgeSkipped(skipped)}`}
        {` ${SCORING_COPY.judgeLater(showUsualWay(showUsesDeviceScoring))}`}
      </p>
    </div>
  );
}
