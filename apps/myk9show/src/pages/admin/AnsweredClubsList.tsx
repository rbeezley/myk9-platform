import { Button } from '@/components/ui/button';
import type { AnsweredClubs } from './useAnsweredClubs';

/** MYK9-2530: past club requests, read-only. No action is offered on any row. */
export function AnsweredClubsList({ rows, isPending, isOffline, isError, refresh }: AnsweredClubs) {
  if (isError) {
    return (
      <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-4">
        <p className="text-base">We couldn&apos;t load the answered club requests.</p>
        <Button
          type="button"
          variant="outline"
          className="mt-3 min-h-11"
          onClick={() => void refresh()}
        >
          Try again
        </Button>
      </div>
    );
  }
  if (isOffline) {
    return (
      <p role="status" className="text-base text-muted-foreground">
        You are offline. Connect to the internet to see the answered club requests.
      </p>
    );
  }
  if (isPending) {
    return (
      <p role="status" className="text-base text-muted-foreground">
        Loading requests…
      </p>
    );
  }
  if (rows.length === 0) {
    return <p className="text-base text-muted-foreground">No club requests have been answered.</p>;
  }

  return (
    <ul className="space-y-3">
      {rows.map(row => (
        <li key={row.key} className="rounded-lg border border-border bg-card p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="min-w-0 text-lg font-semibold [overflow-wrap:anywhere]">
              {row.clubName}
            </h3>
            <span className="text-base font-medium">{row.answer}</span>
          </div>
          <p className="mt-1 text-base text-muted-foreground [overflow-wrap:anywhere]">
            Requested by {row.requestedBy} · {row.requestedOn}
          </p>
          <p className="text-base text-muted-foreground [overflow-wrap:anywhere]">
            {row.answer} by {row.answeredBy}
            {row.answeredOn ? ` · ${row.answeredOn}` : ''}
          </p>
          {row.note && <p className="mt-2 text-base [overflow-wrap:anywhere]">Note: {row.note}</p>}
        </li>
      ))}
    </ul>
  );
}
