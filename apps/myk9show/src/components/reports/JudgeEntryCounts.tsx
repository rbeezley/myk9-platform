import React from 'react';
import { formatTrialLabel } from '@myk9/core';
import { liveReportEntries } from '@/lib/reports/akcReportAccounting';
import type { ReportProps } from '@/lib/reports/types';
import { formatReportDate } from '@/lib/reports/reportUtils';
import { judgeNameOrUnsetLabel } from '@/utils/classJudgeDisplay';

function trialHeading(trial: NonNullable<ReportProps['allTrials']>[number] | undefined): string {
  if (!trial) return '';
  const label = formatTrialLabel({ name: trial.name, trialNumber: trial.trialNumber });
  return trial.date ? `${label}, ${formatReportDate(trial.date)}` : label;
}

function formatEstTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatHHMM(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const JudgeEntryCounts: React.FC<ReportProps> = ({
  showName,
  organization,
  entries: allEntries,
  allClasses,
  allTrials = [],
  sortOrder,
  includeEstimatedTime,
}) => {
  const entries = liveReportEntries(allEntries);
  const showTime = sortOrder === 'with-time' || includeEstimatedTime === true;

  const entriesByClassId = new Map<string, number>();
  for (const e of entries) {
    const key = e.classId ?? '';
    entriesByClassId.set(key, (entriesByClassId.get(key) ?? 0) + 1);
  }

  const judgeMap = new Map<string, typeof allClasses>();
  for (const cls of allClasses ?? []) {
    const judge = judgeNameOrUnsetLabel(cls.judgeName);
    if (!judgeMap.has(judge)) judgeMap.set(judge, []);
    judgeMap.get(judge)!.push(cls);
  }

  const orgTitle = organization ? `${organization} ` : '';

  const judgeData = [...judgeMap.entries()].map(([judge, classes]) => {
    const rows = (classes ?? []).map(cls => {
      const count = entriesByClassId.get(cls.id) ?? 0;
      return { cls, count, estSeconds: count * 45 };
    });
    const judgeTotal = rows.reduce((s, r) => s + r.count, 0);
    const judgeTimeSeconds = rows.reduce((s, r) => s + r.estSeconds, 0);
    // One table per trial, in the host's day order, so each names its trial and day.
    const trialGroups = [...new Set([...allTrials.map(t => t.id), ...rows.map(r => r.cls.trialId)])]
      .map(trialId => ({
        trialId,
        heading: trialHeading(allTrials.find(t => t.id === trialId)),
        rows: rows.filter(r => r.cls.trialId === trialId),
      }))
      .filter(group => group.rows.length > 0);
    return { judge, trialGroups, judgeTotal, judgeTimeSeconds };
  });

  const grandTotal = judgeData.reduce((s, d) => s + d.judgeTotal, 0);
  const grandTimeSeconds = judgeData.reduce((s, d) => s + d.judgeTimeSeconds, 0);

  return (
    <div className="report-page">
      <div className="report-header">
        <div className="report-logo">myK9Show</div>
        <h1 className="report-title">Judge Entry Counts</h1>
        {showName && (
          <p className="report-subtitle">
            {orgTitle}
            {showName}
          </p>
        )}
      </div>

      {judgeData.map(({ judge, trialGroups, judgeTotal, judgeTimeSeconds }) => {
        return (
          <div key={judge} className="stats-section">
            <div className="stats-section-header">{judge}</div>
            {trialGroups.map(({ trialId, heading, rows }) => (
              <table key={trialId} className="report-table">
                <thead>
                  {/* In the thead so it repeats when the table runs onto a second page. */}
                  {heading && (
                    <tr>
                      <th colSpan={showTime ? 5 : 4}>{heading}</th>
                    </tr>
                  )}
                  <tr>
                    <th>Element</th>
                    <th>Level</th>
                    <th>Section</th>
                    <th>Entries</th>
                    {showTime && <th>Est. Time</th>}
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ cls, count, estSeconds }) => (
                    <tr key={cls.id}>
                      <td>{cls.element}</td>
                      <td>{[cls.level, cls.nameExtra].filter(Boolean).join(' ')}</td>
                      <td>{cls.section ?? ''}</td>
                      <td>{count}</td>
                      {showTime && <td>{formatEstTime(estSeconds)}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}
            <div className="stats-element-total">
              {judge}: {judgeTotal} entries
              {showTime ? ` — estimated ${formatHHMM(judgeTimeSeconds)}` : ''}
            </div>
          </div>
        );
      })}

      <div className="stats-footer">
        Grand Total: {grandTotal} entries
        {showTime ? ` — estimated ${formatHHMM(grandTimeSeconds)}` : ''}
      </div>
    </div>
  );
};
