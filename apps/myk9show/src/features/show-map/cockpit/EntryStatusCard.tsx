import { Link, useNavigate } from 'react-router-dom';

import { Button } from '@/components/ui/button';
import { getShowEntryDatesHref } from '@/components/shows/showEditRoutes';
import { getShowPreviewHref } from '@/components/shows/showPreviewRoutes';
import { useCopyShowLink } from '@/features/premium/useCopyShowLink';
import { getTrialTimezone } from '@/features/registries';
import { buildShowDeskLateEntryPath } from '@/pages/RegistrationWizardPage.routes';
import { useShowStatusChange } from '@/components/shows/useShowStatusChange';
import type { ShowJudgeAssignment } from '@/types/judge-types';
import type { Show } from '@/types/show-types';
import { cn } from '@/lib/utils';
import type { ShowMapClassInput, ShowMapTrialInput } from '../showMapTypes';

import {
  buildEntryStatusCard,
  type EntryStatusAction,
  type EntryStatusTone,
} from './entryStatusCardModel';
import { usePublishSteps } from './usePublishSteps';

interface EntryStatusCardProps {
  show: Show;
  trials: ShowMapTrialInput[];
  classes: ShowMapClassInput[];
  now: Date;
  judges?: ReadonlyArray<ShowJudgeAssignment> | undefined;
  /** Where the publish steps are listed, when this card is not on the page that lists them. */
  stepsHref?: string | undefined;
  /** Why "Add late entry" is unavailable (the Actions menu's reason); the button is disabled with it. */
  lateEntryReason?: string | undefined;
  /** Where leaving the exhibitor preview returns to; Show Desk when absent. */
  previewReturnTo?: string | undefined;
}

const PILL: Record<EntryStatusTone, string> = {
  warn: 'bg-warning/15 text-warning',
  info: 'bg-primary/10 text-primary',
  ok: 'bg-success/15 text-success',
};

/** Opens the existing "Before you publish" list (or, in the last week, the show-day checklist). */
function showPublishSteps() {
  const list = document.querySelector<HTMLDetailsElement>('[data-testid="before-you-can-publish"]');
  if (list) {
    list.open = true;
    list.scrollIntoView({ block: 'center' });
    list.querySelector('summary')?.focus();
    return;
  }
  document.getElementById('ready-for-show-day-title')?.scrollIntoView({ block: 'start' });
}

/**
 * MYK9-3058: Show Desk's one answer to "Am I ready to open entries, and what will exhibitors see?"
 * It carries no rules of its own: the steps are counted by the publish list and linked to it, the
 * dates are edited where they already are, and there is deliberately no "open now" button.
 * Secretary only; gone from the start date on, when the class work takes the window.
 */
export function EntryStatusCard({
  show,
  trials,
  classes,
  now,
  judges,
  stepsHref,
  lateEntryReason,
  previewReturnTo,
}: EntryStatusCardProps) {
  const navigate = useNavigate();
  const seeSteps = stepsHref ? () => navigate(stepsHref) : showPublishSteps;
  const { steps, retry } = usePublishSteps(show, trials, classes, judges);
  const { copy, copied, url, blocked } = useCopyShowLink(show.id);
  const change = useShowStatusChange({
    showId: show.id,
    status: show.status,
    clubId: show.clubId,
    onSeeBlockers: seeSteps,
  });
  const card = buildEntryStatusCard({
    status: show.status,
    timeZone: show.entryWindowTimeZone ?? getTrialTimezone(trials[0]),
    now,
    entryOpenDate: show.entryOpenDate,
    entryOpenTime: show.entryOpenTime,
    entryCloseDate: show.entryCloseDate,
    entryCloseTime: show.entryCloseTime,
    steps,
  });
  if (!card) return null;

  const render = (action: EntryStatusAction, main: boolean) => {
    const variant = main ? 'default' : 'link';
    const className = cn('min-h-11', !main && 'h-auto justify-start px-0');
    switch (action.kind) {
      case 'finish-steps':
        return (
          <Button key={action.kind} variant={variant} className={className} onClick={seeSteps}>
            {action.count === 1 ? 'Finish 1 step' : `Finish ${action.count} steps`}
          </Button>
        );
      case 'edit-dates':
        return (
          <Button key={action.kind} variant={variant} className={className} asChild>
            <Link to={getShowEntryDatesHref(show.id)}>
              {action.everyone ? 'Change dates for everyone' : 'Edit entry dates'}
            </Link>
          </Button>
        );
      case 'late-entry':
        return lateEntryReason ? (
          <Button
            key={action.kind}
            variant={variant}
            className={className}
            disabled
            title={lateEntryReason}
          >
            Add late entry
          </Button>
        ) : (
          <Button key={action.kind} variant={variant} className={className} asChild>
            <Link to={buildShowDeskLateEntryPath(show.id)}>Add late entry</Link>
          </Button>
        );
      case 'publish':
        return (
          <Button
            key={action.kind}
            variant={variant}
            className={className}
            disabled={change.isPending || !change.online}
            onClick={() => void change.handleTransition('published')}
          >
            {change.online ? 'Publish show to exhibitors' : 'Reconnect to publish'}
          </Button>
        );
      case 'copy-link':
        return (
          <Button
            key={action.kind}
            variant={variant}
            className={className}
            onClick={() => void copy()}
          >
            {copied ? 'Link copied' : 'Copy entry link'}
          </Button>
        );
      case 'preview':
        return (
          <Button key={action.kind} variant={variant} className={className} asChild>
            <Link to={getShowPreviewHref(show.id, previewReturnTo ?? `/shows/${show.id}`)}>
              Preview as exhibitor
            </Link>
          </Button>
        );
      case 'retry':
        return (
          <Button key={action.kind} variant={variant} className={className} onClick={retry}>
            Try again
          </Button>
        );
    }
  };

  return (
    <section
      aria-labelledby="entry-status-title"
      data-testid="entry-status-card"
      className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl border bg-card px-3 py-2"
    >
      {/* INTENT (MYK9-3082): one row when the card is wide enough for the text (28rem) plus the links, otherwise the links wrap below. No breakpoints, so a narrow detail pane beside the Shows list behaves too. */}
      <div className="min-w-0 flex-[1_1_28rem]">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <h2 id="entry-status-title" className="text-sm font-semibold">
            Entry status
          </h2>
          <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-semibold', PILL[card.tone])}>
            {card.pill}
          </span>
          <p className="text-sm font-semibold">{card.headline}</p>
          <p className="text-sm text-muted-foreground">
            {lateEntryReason && card.primary?.kind === 'late-entry'
              ? `Late entries are unavailable: ${lateEntryReason}.`
              : card.detail}
          </p>
        </div>
        {blocked && card.secondary.some(action => action.kind === 'copy-link') && (
          <div className="mt-2">
            <label htmlFor="entry-status-link" className="text-sm font-medium">
              Copying was blocked. Select the link below and copy it.
            </label>
            <input
              id="entry-status-link"
              readOnly
              value={url}
              onFocus={event => event.currentTarget.select()}
              className="mt-1 min-h-11 w-full rounded-md border bg-background px-3 text-base"
            />
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-0">
        {card.primary && render(card.primary, true)}
        {card.secondary.map(action => render(action, false))}
      </div>
    </section>
  );
}
