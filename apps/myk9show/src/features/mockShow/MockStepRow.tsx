import { Checkbox } from '@/components/ui/checkbox';
import type { MockShowStep } from './mockShowSheet';

interface MockStepRowProps {
  step: MockShowStep;
  ticked: boolean;
  onTick: (stepId: string, ticked: boolean) => void;
  /** True until the saved ticks have loaded, so nothing can overwrite them. */
  disabled?: boolean;
}

/** One step with its tick. The whole row is the tap target, never smaller than 44px. */
export function MockStepRow({ step, ticked, onTick, disabled = false }: MockStepRowProps) {
  // The step's own words name its tick, so a screen reader reads what the step says.
  const textId = `mock-step-${step.id.replace('.', '-')}`;
  return (
    <li>
      <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-md py-1">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center">
          <Checkbox
            checked={ticked}
            onCheckedChange={value => onTick(step.id, value)}
            disabled={disabled}
            aria-labelledby={textId}
          />
        </span>
        <span id={textId} className="min-w-0 flex-1 py-2.5 text-sm sm:text-base">
          <span className="font-semibold">{step.id}</span> {step.text}
          {step.shouldSee && (
            <span className="mt-1 block text-muted-foreground">
              <em className="font-medium not-italic text-foreground">You should see</em>{' '}
              {step.shouldSee}
            </span>
          )}
        </span>
      </label>
    </li>
  );
}
