import React from 'react';
import {
  ACTIVITY_FILTERS,
  dayLabel,
  describeActivity,
  describeActor,
  filterActivity,
  groupByDay,
  timeInZone,
} from './describe';
import { SHOW_ACTIVITY_LIMIT, type ShowActivityRow } from './types';

/**
 * MYK9-1948: what happened on the show, newest first. It only reads: the host resolves the
 * lines from `show_activity_timeline`, which unions records kept for their own purpose, and
 * nothing here writes. Times print in the show's time zone. The Details tab's section renders it
 * into a frame and prints that frame, so what is read is what is printed.
 */
export interface ShowActivityReportProps {
  showId?: string;
  showName: string;
  /** One of `ACTIVITY_FILTERS`' values. */
  filter: string;
  showActivity?: { data: ShowActivityRow[]; isError: boolean; timeZone: string };
}

export const ShowActivityReport: React.FC<ShowActivityReportProps> = ({
  showId,
  showName,
  filter: filterValue,
  showActivity,
}) => {
  const header = (
    <div className="report-header">
      <div className="report-logo">myK9Show</div>
      <h1 className="report-title">Show Activity</h1>
      {showName && <p className="report-subtitle">{showName}</p>}
    </div>
  );

  if (!showActivity || showActivity.isError) {
    return (
      <div className="report-page">
        {header}
        <p role="alert" className="report-warning">
          We couldn&apos;t load this show&apos;s activity, so this report is not complete. If
          you&apos;re offline, connect, then close the report and open it again.
        </p>
      </div>
    );
  }

  const filter = ACTIVITY_FILTERS.find(f => f.value === filterValue) ?? ACTIVITY_FILTERS[0];
  const rows = filterActivity(showActivity.data, filter.value);
  const days = groupByDay(rows, showActivity.timeZone);
  const mayBeCutOff = showActivity.data.length >= SHOW_ACTIVITY_LIMIT;

  return (
    <div className="report-page">
      {header}
      <p className="report-subtitle">
        {filter.label} · times in {showActivity.timeZone.replace(/_/g, ' ')}
      </p>
      {mayBeCutOff && (
        <p role="status" className="report-warning">
          This is the newest {SHOW_ACTIVITY_LIMIT} lines. Older activity is not shown.
        </p>
      )}
      {days.length === 0 ? (
        <p className="report-empty-state">
          {showActivity.data.length > 0
            ? `No loaded activity matches "${filter.label}". Choose a different filter to see the rest.`
            : 'Nothing has been recorded for this show yet.'}
        </p>
      ) : (
        days.map(({ day, rows: dayRows }) => (
          <div key={day} className="catalog-trial-section">
            <h2 className="catalog-trial-header">{dayLabel(day)}</h2>
            <table className="report-table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>What happened</th>
                  <th>Who</th>
                </tr>
              </thead>
              <tbody>
                {dayRows.map((row, index) => {
                  const text = describeActivity(row);
                  return (
                    <tr key={`${row.occurredAt}-${row.kind}-${index}`}>
                      <td>{timeInZone(row.occurredAt, showActivity.timeZone)}</td>
                      <td>
                        {showId && row.classId && row.trialId ? (
                          <a
                            href={`/shows/${showId}/trials/${row.trialId}/classes/${row.classId}/secretary`}
                            target="_top"
                            className="report-link"
                          >
                            {text}
                          </a>
                        ) : (
                          text
                        )}
                      </td>
                      <td>{describeActor(row)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ))
      )}
    </div>
  );
};
