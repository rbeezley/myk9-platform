/**
 * CloneStatusBanner — the status of a clone in progress and every way out of it.
 *
 * Rendered by ShowDetailsStep beside the clone picker and driven only by the wizard store's
 * clone state, never by the show-list query. A loading clone locks the form, so its Cancel
 * must not disappear when that query errors or empties (MYK9-604). Every recovery action
 * uses the 44px `touch` size (docs/INTENT.md, "Large touch targets").
 */
import React, { useEffect } from 'react';
import { Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useShowsQuery } from '@/hooks/queries/useShowsDatabase';
import { useWizardStore } from '@/store/wizardStore';
import { useCloneFromShow } from './useCloneFromShow';
import { summarizeClone, type CloneSummary, type CloneSummaryItem } from './cloneSummary';

/** Bring an existing field on this step into view and focus it (no new navigation). */
function goToField(targetId: string) {
  const el = document.getElementById(targetId);
  if (!el) return;
  el.scrollIntoView?.({ block: 'center' });
  el.focus({ preventScroll: true });
}

const SummaryGroup: React.FC<{
  title: string;
  items: CloneSummaryItem[];
  testId: string;
}> = ({ title, items, testId }) => {
  // The banner is on Start and Basics; a field on a later step (the judges are on Officials, MYK9-3047)
  // gets no button: jumping there would skip the steps in between. The text still says it.
  const currentStep = useWizardStore(state => state.currentStep);
  if (items.length === 0) return null;
  return (
    <div data-testid={testId} className="space-y-1">
      <h3 className="text-sm font-medium text-foreground">{title}</h3>
      <ul className="space-y-1 text-sm text-muted-foreground">
        {items.map(({ text, targetId, targetStep, fieldLabel }) => (
          <li key={text} className="flex flex-col items-start gap-1">
            {text}
            {targetId && (targetStep === undefined || targetStep === currentStep) && (
              <Button
                type="button"
                variant="outline"
                size="touch"
                onClick={() => goToField(targetId)}
              >
                {fieldLabel}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
};

const CloneSummaryGroups: React.FC<{ summary: CloneSummary }> = ({ summary }) => (
  <div className="space-y-3">
    <SummaryGroup
      title="Needs your confirmation"
      items={summary.needsConfirm}
      testId="clone-summary-confirm"
    />
    <SummaryGroup title="Carried forward" items={summary.carried} testId="clone-summary-carried" />
    <SummaryGroup
      title="Left blank or reset"
      items={summary.cleared}
      testId="clone-summary-cleared"
    />
  </div>
);

export const CloneStatusBanner: React.FC = () => {
  const { cloneHydration, cloneGeneration, cancelCloneHydration, resetWizard, show, trials } =
    useWizardStore();
  const { data: shows = [] } = useShowsQuery();
  const startClone = useCloneFromShow();

  // Leaving the step mid-load cancels the clone so its late snapshot never lands. Unmount
  // only: the store is read at cleanup time, never captured from a render.
  useEffect(
    () => () => {
      const { cloneHydration: latest, cloneGeneration: generation } = useWizardStore.getState();
      if (latest.status === 'hydrating') useWizardStore.getState().cancelCloneHydration(generation);
    },
    []
  );

  const { status, sourceShowId, sourceShowName } = cloneHydration;
  if (status === 'idle') return null;

  const dismiss = () => cancelCloneHydration(cloneGeneration);
  // Retry needs the source show's full record; if the list no longer has it, only dismiss.
  const retrySource = shows.find(show => show.id === sourceShowId);

  return (
    <div
      data-testid="clone-status"
      className="rounded-2xl border border-primary/20 bg-primary/5 p-5 space-y-3"
    >
      {sourceShowName && (
        <div className="flex items-center gap-1.5 text-sm font-medium text-primary">
          <Check className="h-4 w-4 flex-shrink-0" />
          <span className="truncate">{sourceShowName}</span>
        </div>
      )}

      {status === 'hydrating' && (
        <>
          <p className="text-sm text-muted-foreground" role="status" aria-live="polite">
            Loading the complete show before applying the clone. Editing is paused until it
            finishes.
          </p>
          <Button type="button" variant="outline" size="touch" onClick={dismiss}>
            Cancel clone
          </Button>
        </>
      )}

      {status === 'failed' && (
        <>
          <p className="text-sm text-destructive" role="alert">
            We could not load the cloned classes. Your current draft is unchanged.
          </p>
          <div className="flex flex-wrap gap-2">
            {retrySource && (
              <Button
                type="button"
                variant="outline"
                size="touch"
                onClick={() => void startClone(retrySource)}
              >
                Try clone again
              </Button>
            )}
            <Button type="button" variant="outline" size="touch" onClick={dismiss}>
              Choose another show
            </Button>
          </div>
        </>
      )}

      {status === 'ready' && (
        <>
          {cloneHydration.snapshot && (
            <CloneSummaryGroups
              summary={summarizeClone(cloneHydration.snapshot, { show, trials })}
            />
          )}
          <Button type="button" variant="outline" size="touch" onClick={resetWizard}>
            Start fresh
          </Button>
        </>
      )}
    </div>
  );
};
