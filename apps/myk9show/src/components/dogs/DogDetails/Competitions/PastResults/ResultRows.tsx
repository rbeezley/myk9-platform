import React from 'react';
import { Link } from 'react-router-dom';
import ShowSourceBadge from '../ShowSourceBadge';
import { ResultBadge } from '@/components/common/ResultBadge';
import { useElementWidth } from '@/hooks/useElementWidth';
import { formatFaultCount } from '@/features/_shared/faultLabel';
import { formatSecondsAsMSSCC } from '@/lib/format/searchTime';
import { formatLongDate } from '@/lib/format/dates';
import RunDetail from './RunDetail';

/** One run, from myK9Show or added by hand, already masked to what this viewer may see. */
export interface ResultRow {
  key: string;
  source: 'myK9Show' | 'external';
  /** ISO date, '' when unknown. */
  date: string;
  showName: string;
  showHref?: string | undefined;
  className: string;
  element: string | null;
  level: string | null;
  /** '' when there is none to name. */
  judge: string;
  /** null while the class's results are not posted. */
  status: string | null;
  placement: number | null;
  preliminary: boolean;
  /** A result staff can read before its class is posted: the figures above the list skip it. */
  notCounted?: boolean;
  seconds: number | null;
  faults: number | null;
  /** The judge's words; the view sends them only to staff and the dog's own people. */
  reason?: string | null | undefined;
  points: number | null;
  actions?: React.ReactNode;
}

const CHIP = 'px-2 py-1 rounded-full bg-muted text-muted-foreground text-xs font-medium';
/** Below this the columns no longer fit, and each run becomes a card. */
const TABLE_MIN_WIDTH = 640;

const dateLabel = (date: string) => (date ? formatLongDate(date) : 'Date unavailable');

function ShowName({ row }: { row: ResultRow }) {
  return row.showHref ? (
    <Link className="myk9-record-title hover:text-primary" to={row.showHref}>
      {row.showName}
    </Link>
  ) : (
    <span className="myk9-record-title">{row.showName}</span>
  );
}

function Outcome({ row }: { row: ResultRow }) {
  // MYK9-2766: the view withholds a scored result until its class is posted.
  if (row.status == null) {
    return <span className="text-sm text-muted-foreground">Results not posted yet</span>;
  }
  return (
    <div className="flex gap-2 flex-wrap">
      <ResultBadge resultStatus={row.status} softNq />
      {row.placement != null && <span className={CHIP}>#{row.placement}</span>}
      {(row.notCounted || row.preliminary) && (
        <span className={CHIP}>
          {row.notCounted ? 'not posted, not counted yet' : 'preliminary'}
        </span>
      )}
      {row.points != null && <span className={CHIP}>{row.points} pts</span>}
    </div>
  );
}

const HEADINGS = ['Date', 'Show and class', 'Judge', 'Result', 'Time', 'Faults'];

function ResultTable({ rows }: { rows: ResultRow[] }) {
  return (
    <table className="w-full text-left text-sm">
      <thead>
        <tr className="border-b border-border text-xs text-muted-foreground">
          {HEADINGS.map(heading => (
            <th key={heading} scope="col" className="px-1.5 py-2 font-medium">
              {heading}
            </th>
          ))}
          <th scope="col">
            <span className="sr-only">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map(row => (
          <tr key={row.key} className="border-b border-border align-top last:border-0">
            <td className="px-1.5 py-3">
              {dateLabel(row.date)}
              <div>
                <ShowSourceBadge source={row.source} />
              </div>
            </td>
            <td className="px-1.5 py-3">
              <ShowName row={row} />
              <div className="text-muted-foreground">{row.className}</div>
            </td>
            <td className="px-1.5 py-3">{row.judge}</td>
            <td className="px-1.5 py-3">
              <Outcome row={row} />
              {row.status != null && row.reason && (
                <div className="mt-1 break-words text-muted-foreground">
                  Judge’s reason: {row.reason}
                </div>
              )}
            </td>
            <td className="px-1.5 py-3 tabular-nums">
              {row.status != null && row.seconds != null && formatSecondsAsMSSCC(row.seconds)}
            </td>
            <td className="px-1.5 py-3">{row.status != null && formatFaultCount(row.faults)}</td>
            <td className="py-2">{row.actions}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ResultCards({ rows }: { rows: ResultRow[] }) {
  return (
    <ul className="space-y-3">
      {rows.map(row => (
        <li key={row.key} className="myk9-record-card">
          <div className="myk9-record-header">
            <ShowName row={row} />
            {row.actions}
          </div>
          <div className="myk9-record-content">
            <div className="myk9-record-meta mb-2">
              {row.className}
              {row.judge ? ` \u2022 Judge: ${row.judge}` : ''}
            </div>
            <div className="mb-2">
              <Outcome row={row} />
            </div>
            {row.status != null && (
              <RunDetail seconds={row.seconds} faults={row.faults} reason={row.reason} />
            )}
            <div className="myk9-record-meta mb-1">{dateLabel(row.date)}</div>
            <ShowSourceBadge source={row.source} />
          </div>
        </li>
      ))}
    </ul>
  );
}

const ResultRows: React.FC<{ rows: ResultRow[] }> = ({ rows }) => {
  const { ref, width } = useElementWidth<HTMLDivElement>();
  return (
    <div ref={ref}>
      {width !== null && width >= TABLE_MIN_WIDTH ? (
        <ResultTable rows={rows} />
      ) : (
        <ResultCards rows={rows} />
      )}
    </div>
  );
};

export default ResultRows;
