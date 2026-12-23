import { useId } from 'react';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox/checkbox';
import { SCORING_COPY, showUsualWay, type JudgeScoringModel } from './classScoringModel';

/** Both halves wrap on a 375px phone; min-h-11 keeps the 44px target (MYK9-2318). */
const SEGMENT_CLASS = 'h-auto min-h-11 whitespace-normal rounded-none px-5 text-left shadow-none';

/**
 * How one class is scored (MYK9-1971): two halves of one control, the current one pressed. While
 * the class has no choice of its own and the show's switch is unknown, neither is pressed; both
 * still draft. The pick is a draft until Save Changes (MYK9-2805).
 */
export function ClassScoringSwitch({
  className,
  onPaper,
  showUsesDeviceScoring,
  onChoose,
}: {
  className: string;
  /** What the class will be once saved; null while that is unknown. */
  onPaper: boolean | null;
  showUsesDeviceScoring: boolean | null | undefined;
  onChoose: (onPaper: boolean) => void;
}) {
  const usual = showUsualWay(showUsesDeviceScoring);
  return (
    <div className="space-y-1.5">
      <div
        role="group"
        aria-label={`${SCORING_COPY.fieldLabel} for ${className}`}
        className="inline-flex max-w-full overflow-hidden rounded-md border border-input"
      >
        {([true, false] as const).map(paper => (
          <Button
            key={String(paper)}
            type="button"
            variant={onPaper === paper ? 'default' : 'ghost'}
            aria-pressed={onPaper === paper}
            className={SEGMENT_CLASS}
            onClick={() => onChoose(paper)}
          >
            {paper ? SCORING_COPY.paper : SCORING_COPY.phone}
          </Button>
        ))}
      </div>
      {usual && <p className="text-sm text-muted-foreground">{SCORING_COPY.showDefault(usual)}</p>}
    </div>
  );
}

/**
 * The same way for every class this judge still has to run, on every day of the show
 * (MYK9-1971, a checkbox since MYK9-2856). Saving it writes each class's `scores_on_paper`;
 * nothing is stored on the judge. Unchecked by default, because it reaches past this class.
 */
export function JudgeScoringChoice({
  judgeName,
  model,
  onPaper,
  checked,
  onToggle,
}: {
  judgeName: string;
  model: JudgeScoringModel;
  /** The way the class is set above; null while unknown, and then there is nothing to copy. */
  onPaper: boolean | null;
  checked: boolean;
  onToggle: (checked: boolean) => void;
}) {
  const id = useId();
  const { state, targets, skipped, paperCount, phoneCount } = model;
  const count = targets.length;
  return (
    <div className="flex items-start gap-3">
      <Checkbox
        id={id}
        className="mt-3 h-5 w-5"
        checked={checked}
        disabled={onPaper === null}
        onCheckedChange={onToggle}
        aria-describedby={`${id}-help`}
      />
      <div className="min-w-0">
        {/* The label is the checkbox's 44px target (docs/INTENT.md § Accessibility First). */}
        <label htmlFor={id} className="flex min-h-11 items-center text-sm font-semibold">
          {SCORING_COPY.judgeAll(count, judgeName, onPaper)}
        </label>
        <p id={`${id}-help`} className="text-sm text-muted-foreground">
          {state === 'mixed' && SCORING_COPY.judgeMixed(paperCount, phoneCount)}
          {(state === 'paper' || state === 'phone') && SCORING_COPY.judgeNow(count, state)}
          {checked && ` ${SCORING_COPY.judgeOnSave(count)}`}
          {skipped > 0 && ` ${SCORING_COPY.judgeSkipped(skipped)}`}
        </p>
      </div>
    </div>
  );
}
