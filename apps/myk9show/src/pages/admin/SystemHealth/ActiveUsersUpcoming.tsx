/** MYK9-3866: how many people each coming show could put on the app, before show day. */
import { formatWeekdayMonthDay } from '@/lib/format/dates';
import type { UpcomingShow } from '@/features/admin-system-health/usePresenceSummary';

export function ActiveUsersUpcoming({ shows }: { shows: UpcomingShow[] }) {
  return (
    <div>
      <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        Upcoming shows: people entered
      </h3>
      {shows.length === 0 ? (
        <p className="mt-1 text-sm text-muted-foreground">No upcoming shows.</p>
      ) : (
        <ul className="mt-1 flex flex-col divide-y divide-border">
          {shows.map(s => (
            <li key={s.show_id} className="flex items-center gap-3 px-2 py-1.5 text-sm">
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{s.name}</span>
                <span className="block text-xs text-muted-foreground">
                  {formatWeekdayMonthDay(s.start_date)} ·{' '}
                  {s.entries_closed ? 'entries closed' : 'entries not closed'}
                </span>
              </span>
              <span className="font-mono tabular-nums">
                {s.entered_people} {s.entered_people === 1 ? 'person' : 'people'}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
