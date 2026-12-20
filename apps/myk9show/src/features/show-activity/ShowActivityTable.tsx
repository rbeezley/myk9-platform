import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { dateTimeFormatter, describeActivity, describeActor, zoneLabel } from './describe';
import type { ShowActivityRow } from './types';

interface ShowActivityTableProps {
  showId: string;
  rows: readonly ShowActivityRow[];
  timeZone: string;
}

/**
 * MYK9-3253: the activity as a native table in the app's own theme (it was a white print sheet in
 * a frame). It shows only what the server returned: no line, name or actor is filled in here, and
 * a missing actor reads "Not recorded" (describeActor).
 */
function WhatHappened({ showId, row }: { showId: string; row: ShowActivityRow }) {
  const text = describeActivity(row);
  if (!row.classId || !row.trialId) return <>{text}</>;
  return (
    <Link
      to={`/shows/${showId}/trials/${row.trialId}/classes/${row.classId}/secretary`}
      className="text-primary underline-offset-2 hover:underline"
    >
      {text}
    </Link>
  );
}

export function ShowActivityTable({ showId, rows, timeZone }: ShowActivityTableProps) {
  // One formatter and one zone label per render, not one per line.
  const format = useMemo(() => dateTimeFormatter(timeZone), [timeZone]);
  const zone = useMemo(() => zoneLabel(timeZone), [timeZone]);
  // Tailwind's `sm` breakpoint: only one of the two layouts is ever built.
  const wide = useMediaQuery('(min-width: 640px)', true);
  if (wide) {
    return (
      <div className="max-h-[28rem] overflow-auto rounded-md border">
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">Show activity, newest first</caption>
          <thead className="sticky top-0 bg-muted text-left text-xs font-medium text-muted-foreground">
            <tr>
              <th scope="col" className="whitespace-nowrap px-3 py-2">
                Date &amp; time ({zone})
              </th>
              <th scope="col" className="px-3 py-2">
                What happened
              </th>
              <th scope="col" className="px-3 py-2">
                Who
              </th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((row, index) => (
              <tr key={`${row.occurredAt}-${row.kind}-${index}`} className="align-top">
                <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
                  {format.format(new Date(row.occurredAt))}
                </td>
                <td className="px-3 py-2">
                  <WhatHappened showId={showId} row={row} />
                </td>
                <td className="whitespace-nowrap px-3 py-2">{describeActor(row)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <>
      {/* Phones: one stacked line per event, so nothing scrolls sideways. */}
      <ul
        aria-label="Show activity, newest first"
        className="max-h-[28rem] divide-y overflow-y-auto rounded-md border text-sm"
      >
        {rows.map((row, index) => (
          <li key={`${row.occurredAt}-${row.kind}-${index}`} className="space-y-1 px-3 py-2">
            <div className="flex justify-between gap-3 text-xs text-muted-foreground">
              <span>
                {format.format(new Date(row.occurredAt))} {zone}
              </span>
              <span>{describeActor(row)}</span>
            </div>
            <div>
              <WhatHappened showId={showId} row={row} />
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
