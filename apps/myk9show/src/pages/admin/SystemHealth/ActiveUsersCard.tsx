/**
 * "Active users" card on /admin/health (MYK9-3023): how many people have the app open right now,
 * the busiest 5 minutes of each recent day, and for each show the most people online at once next
 * to the number of different people entered, so capacity can be planned per show size.
 *
 * INTENT: "online" means a heartbeat in the last 5 minutes, and the card says so. A failed read says
 * so; it never shows zero as if nobody were online. Entered counts people, not dog entries.
 */
import { BoardCard, Eyebrow } from './HealthBoardPrimitives';
import { usePresenceSummary } from '@/features/admin-system-health/usePresenceSummary';

const CHICAGO_TIME = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Chicago',
  hour: 'numeric',
  minute: '2-digit',
});

function clock(iso: string): string {
  const when = new Date(iso);
  return CHICAGO_TIME.format(when);
}

export function ActiveUsersCard() {
  const { data, isLoading, error, refetch } = usePresenceSummary();
  const days = (data?.days ?? []).slice(0, 7);
  const shows = (data?.shows ?? []).slice(0, 6);

  let body;
  if (isLoading) {
    body = <p className="mt-2 text-sm text-muted-foreground">Loading active users</p>;
  } else if (error || !data) {
    body = (
      <p className="mt-2 text-sm text-destructive">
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
    body = (
      <>
        <p className="mt-3 flex items-baseline gap-2">
          <span className="font-mono text-3xl font-semibold tabular-nums">{data.active_now}</span>
          <span className="text-sm text-muted-foreground">online now</span>
        </p>
        <h3 className="mt-4 text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Peak online at once, by day
        </h3>
        {days.length === 0 ? (
          <p className="mt-1 text-sm text-muted-foreground">
            No activity recorded yet. The first counts appear within a few minutes of use.
          </p>
        ) : (
          <ul className="mt-1 flex flex-col divide-y divide-border">
            {days.map(d => (
              <li key={d.day} className="flex items-center gap-3 py-1.5 text-sm">
                <span className="flex-1">{d.day}</span>
                <span className="font-mono tabular-nums">{d.peak_users}</span>
                <span className="text-xs text-muted-foreground">at {clock(d.peak_at)}</span>
              </li>
            ))}
          </ul>
        )}
        <h3 className="mt-4 text-xs font-medium uppercase tracking-wide text-muted-foreground">
          By show: peak online against people entered
        </h3>
        {shows.length === 0 ? (
          <p className="mt-1 text-sm text-muted-foreground">No show has recorded activity yet.</p>
        ) : (
          <ul className="mt-1 flex flex-col divide-y divide-border">
            {shows.map(s => (
              <li key={s.show_id} className="py-1.5 text-sm">
                <span className="font-medium">{s.name}</span>
                <span className="block text-xs text-muted-foreground">
                  {s.entered_people} {s.entered_people === 1 ? 'person' : 'people'} entered, up to{' '}
                  {s.peak_users} online at once
                  {s.entered_people > 0 &&
                    ` (${Math.round((s.peak_users / s.entered_people) * 100)}% of entered)`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </>
    );
  }

  return (
    <BoardCard>
      <Eyebrow as="h2">Active users</Eyebrow>
      <p className="mt-1 text-xs text-muted-foreground">
        Online means the app was open in the last 5 minutes. Shows count only devices that were
        inside that show, staff and spectators included.
      </p>
      {body}
    </BoardCard>
  );
}
