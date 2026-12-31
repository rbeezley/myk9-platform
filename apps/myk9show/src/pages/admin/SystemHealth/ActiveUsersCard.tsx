/**
 * "Active users" card on /admin/health (MYK9-3023, MYK9-3351): how many people have the app open
 * right now, how that rose and fell through a chosen day, and the busiest moments by day and by show
 * (next to the number of different people entered, so capacity can be planned per show size).
 * MYK9-3866: upcoming shows list their people entered before anyone is online.
 *
 * INTENT: "online" means a heartbeat in the last 5 minutes, and the card says so. A failed read says
 * so; it never shows zero as if nobody were online. Entered counts people, not dog entries.
 */
import { useState } from 'react';
import { BoardCard, Eyebrow } from './HealthBoardPrimitives';
import { ActiveUsersCompare } from './ActiveUsersCompare';
import { ActiveUsersDay } from './ActiveUsersDay';
import { ActiveUsersUpcoming } from './ActiveUsersUpcoming';
import { usePresenceSummary } from '@/features/admin-system-health/usePresenceSummary';

export function ActiveUsersCard() {
  const { data, isLoading, error, refetch } = usePresenceSummary();
  const [day, setDay] = useState<string | null>(null);
  const [showId, setShowId] = useState<string | null>(null);

  let online;
  if (isLoading) {
    online = <p className="text-sm text-muted-foreground">Loading active users</p>;
  } else if (error || !data) {
    online = (
      <p className="text-sm text-destructive">
        Couldn&rsquo;t read the active-user counts.{' '}
        <button
          type="button"
          className="underline underline-offset-4"
          onClick={() => void refetch()}
        >
          Try again
        </button>
      </p>
    );
  } else {
    online = (
      <p className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-mono text-3xl font-semibold tabular-nums">{data.active_now}</span>
        <span className="text-sm text-muted-foreground">online now</span>
        <span className="text-xs text-muted-foreground">signed-in accounts, all shows</span>
      </p>
    );
  }

  return (
    <BoardCard>
      <div className="flex flex-col gap-4">
        <Eyebrow as="h2">Active users</Eyebrow>
        {online}
        {data?.upcoming && !error && <ActiveUsersUpcoming shows={data.upcoming} />}
        <ActiveUsersDay day={day} showId={showId} onDay={setDay} onShow={setShowId} />
        {data && !error && (
          <ActiveUsersCompare
            summary={data}
            day={day}
            showId={showId}
            onPickDay={setDay}
            onPickShow={setShowId}
          />
        )}
      </div>
    </BoardCard>
  );
}
