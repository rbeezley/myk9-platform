import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CheckCircle2, CircleHelp, Loader2 } from 'lucide-react';

import { LoadingSkeleton } from '@/components/common/LoadingSkeleton';
import { getShowHomeHref } from '@/features/show-map/cockpit/cockpitRoutes';
import { namedWhenFolded } from '@/features/show-map/cockpit/attentionKinds';
import type { SecretaryCockpitAttention } from '@/features/show-map/cockpit/secretaryCockpitTypes';
import { WaitlistSpotChoice } from '@/features/show-map/cockpit/WaitlistSpotChoice';
import {
  getClosedShowEntryBlock,
  isShowClosedForEntries,
} from '@/features/show-map/closedShowEntryBlock';
import { DRAW_DUE_ITEM_ID } from '@/features/show-map/showAttention';
import { useShowAttention } from '@/features/show-map/useShowAttention';
import { PublishAttentionGroups } from '@/features/publishing/PublishAttentionGroups';
import { useFastShowDetails } from '@/hooks/useFastShowDetails';
import type { Show } from '@/types/show-types';

import { attentionDestinationName } from './attentionDestination';

/** Where an item opens. Class commands run on Show Desk, so they link to that class there. */
function itemHref(showId: string, item: SecretaryCockpitAttention): string | null {
  if (item.destination?.kind === 'href') return item.destination.href;
  if (item.destination?.kind === 'command') {
    return getShowHomeHref({
      showId,
      state: { statuses: [], ...(item.classId ? { focusedClassId: item.classId } : {}) },
    });
  }
  return null;
}

function AttentionList({
  showId,
  title,
  items,
  classNameById,
}: {
  showId: string;
  title: string;
  classNameById: ReadonlyMap<string, string>;
  items: readonly SecretaryCockpitAttention[];
}) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby={`attention-${title}`} className="space-y-2">
      <h2 id={`attention-${title}`} className="text-sm font-semibold">
        {title}
      </h2>
      <ul className="divide-y rounded-xl border bg-card">
        {items.map(item => {
          const href = itemHref(showId, item);
          const className = item.classId ? classNameById.get(item.classId) : undefined;
          const text = className ? `${className} · ${item.label}` : item.label;
          // A reason that only repeats the row adds nothing to read.
          const reason =
            item.reason && item.reason !== item.label && item.reason !== text ? item.reason : null;
          const destinationName = attentionDestinationName(item);
          const openLabel = destinationName ? `Open ${destinationName}` : 'Open';
          return (
            <li
              key={item.id}
              className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 px-4 py-2"
            >
              <span className="min-w-0 flex-1 basis-48 text-sm">
                {text}
                {reason && <span className="block text-xs text-muted-foreground">{reason}</span>}
              </span>
              {href && (
                <Link
                  to={href}
                  // The visible words lead the name, then the item, so two "Open" links differ.
                  aria-label={`${openLabel}: ${text}`}
                  className="inline-flex min-h-11 min-w-11 max-w-full shrink-0 items-center justify-center text-sm font-medium text-primary underline-offset-2 hover:underline"
                >
                  {openLabel}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function NeedsAttentionBody({ show }: { show: Show }) {
  const attention = useShowAttention(show);
  // MYK9-3423: a draw waiting to be run is time-bound, so it sits above everything else.
  const drawDue = attention.items.filter(item => item.id === DRAW_DUE_ITEM_ID);
  const blockers = attention.items.filter(
    item => namedWhenFolded(item) && item.id !== DRAW_DUE_ITEM_ID
  );
  const rest = attention.items.filter(item => !namedWhenFolded(item));
  // The card keeps a sent offer's confirmation on screen (MYK9-2968), so it stays mounted and says
  // whether it shows anything; the empty state waits only while it does.
  const [waitlistCardShows, setWaitlistCardShows] = useState(false);
  return (
    <div className="space-y-4">
      {/* The tab label carries the count; the heading does not repeat it (owner, MYK9-3285). */}
      <h1 className="text-lg font-semibold">Needs Attention</h1>
      {attention.pending && (
        <p
          role="status"
          className="flex items-center gap-2 rounded-xl border bg-muted/40 px-4 py-3 text-sm text-muted-foreground"
        >
          <Loader2
            className="h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none"
            aria-hidden="true"
          />
          Still checking. More may appear here in a moment.
        </p>
      )}
      {/* A read still on its way has not failed, so the reconnect advice waits until it settles. */}
      {attention.incomplete && !attention.pending && (
        <p
          role="status"
          className="flex items-center gap-2 rounded-xl border bg-muted/40 px-4 py-3 text-sm text-muted-foreground"
        >
          <CircleHelp className="h-4 w-4 shrink-0" aria-hidden="true" />
          Some checks could not run, so there may be more than shown. Reconnect or try again.
        </p>
      )}
      {attention.count === 0 &&
        !attention.incomplete &&
        !attention.pending &&
        !waitlistCardShows && (
          <p
            role="status"
            className="flex items-center gap-3 rounded-xl border border-success/30 bg-success/10 px-4 py-3 text-sm font-medium text-success"
          >
            <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            Nothing needs attention.
          </p>
        )}
      <AttentionList
        showId={show.id}
        title="Random draw"
        items={drawDue}
        classNameById={attention.classNameById}
      />
      <PublishAttentionGroups publish={attention.publish} />
      <WaitlistSpotChoice
        showId={show.id}
        waitlist={attention.waitlist}
        timeZone={attention.timeZone}
        trialLabelById={attention.trialLabelById}
        closedBlock={getClosedShowEntryBlock(isShowClosedForEntries(show.status), 'accept')}
        onHasContent={setWaitlistCardShows}
      />
      <AttentionList
        showId={show.id}
        title="Blocking the show"
        items={blockers}
        classNameById={attention.classNameById}
      />
      <AttentionList
        showId={show.id}
        title="Other work"
        items={rest}
        classNameById={attention.classNameById}
      />
    </div>
  );
}

/** MYK9-3254: the one place for everything outstanding on the show. */
export default function NeedsAttentionPage() {
  const { id } = useParams<{ id?: string }>();
  const { show, isLoading } = useFastShowDetails(id);
  if (isLoading || !show) return <LoadingSkeleton variant="cards" count={2} />;
  return <NeedsAttentionBody show={show} />;
}
