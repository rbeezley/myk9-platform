import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CheckCircle2, CircleHelp } from 'lucide-react';

import { LoadingSkeleton } from '@/components/common/LoadingSkeleton';
import { getShowHomeHref } from '@/features/show-map/cockpit/cockpitRoutes';
import { namedWhenFolded } from '@/features/show-map/cockpit/attentionKinds';
import type { SecretaryCockpitAttention } from '@/features/show-map/cockpit/secretaryCockpitTypes';
import { WaitlistSpotChoice } from '@/features/show-map/cockpit/WaitlistSpotChoice';
import {
  getClosedShowEntryBlock,
  isShowClosedForEntries,
} from '@/features/show-map/closedShowEntryBlock';
import { useShowAttention } from '@/features/show-map/useShowAttention';
import { useFastShowDetails } from '@/hooks/useFastShowDetails';
import type { Show } from '@/types/show-types';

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
          return (
            <li
              key={item.id}
              className="flex min-h-11 items-center justify-between gap-3 px-4 py-2"
            >
              <span className="text-sm">
                {text}
                {reason && <span className="block text-xs text-muted-foreground">{reason}</span>}
              </span>
              {href && (
                <Link
                  to={href}
                  className="min-h-11 shrink-0 content-center text-sm font-medium text-primary underline-offset-2 hover:underline"
                >
                  {item.destinationName ? `Open ${item.destinationName}` : 'Open'}
                  {className && <span className="sr-only"> for {className}</span>}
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
  const blockers = attention.items.filter(namedWhenFolded);
  const rest = attention.items.filter(item => !namedWhenFolded(item));
  // Once a waitlist spot has been open the card stays, so a sent offer's confirmation (or its
  // failure line) is still readable after the spot clears (MYK9-2968, moved here by MYK9-3254).
  const [waitlistSeen, setWaitlistSeen] = useState(false);
  if (attention.waitlistPending && !waitlistSeen) setWaitlistSeen(true);
  const showWaitlistCard = attention.waitlistPending || waitlistSeen;

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">
        Needs Attention
        <span className="ml-2 rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold">
          {attention.countLabel}
        </span>
      </h1>
      {attention.incomplete && (
        <p
          role="status"
          className="flex items-center gap-2 rounded-xl border bg-muted/40 px-4 py-3 text-sm text-muted-foreground"
        >
          <CircleHelp className="h-4 w-4 shrink-0" aria-hidden="true" />
          Some checks could not run, so there may be more than shown. Reconnect or try again.
        </p>
      )}
      {attention.items.length === 0 && !attention.incomplete && !showWaitlistCard && (
        <p
          role="status"
          className="flex items-center gap-3 rounded-xl border border-success/30 bg-success/10 px-4 py-3 text-sm font-medium text-success"
        >
          <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
          Nothing needs attention.
        </p>
      )}
      {showWaitlistCard && (
        <WaitlistSpotChoice
          showId={show.id}
          waitlist={attention.waitlist}
          timeZone={attention.timeZone}
          trialLabelById={attention.trialLabelById}
          closedBlock={getClosedShowEntryBlock(isShowClosedForEntries(show.status), 'accept')}
        />
      )}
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
