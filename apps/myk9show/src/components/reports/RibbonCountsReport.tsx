import React from 'react';
import { formatTrialLabel } from '@myk9/core';
import { getRegistrySportName } from '@/features/registries';
import {
  addRibbonCounts,
  countRibbons,
  emptyRibbonCounts,
  type RibbonCounts,
} from '@/lib/reports/ribbonCounts';
import { formatReportDate } from '@/lib/reports/reportUtils';
import type { ReportEntry, ReportProps } from '@/lib/reports/types';
import { judgeNameOrUnsetLabel } from '@/utils/classJudgeDisplay';
import { ReportBrand } from './ReportBrand';

const PLACE_LABELS = ['1st', '2nd', '3rd', '4th'] as const;

function RibbonCells({ counts }: { counts: RibbonCounts }) {
  return (
    <>
      {counts.placements.map((n, i) => (
        <td key={PLACE_LABELS[i]}>{n}</td>
      ))}
      <td>{counts.qualifying}</td>
      <td>{counts.total}</td>
    </>
  );
}

/**
 * Ribbons by class and judge, for ordering and packing (MYK9-3067). One report per trial, which
 * is one judge-day, so the show scope prints one page per day. Counting lives in `ribbonCounts`.
 */
export const RibbonCountsReport: React.FC<ReportProps> = ({
  showName,
  organization,
  trial,
  allClasses = [],
  entries,
}) => {
  const entriesByClass = new Map<string, ReportEntry[]>();
  for (const entry of entries) {
    const key = entry.classId ?? '';
    const list = entriesByClass.get(key);
    if (list) list.push(entry);
    else entriesByClass.set(key, [entry]);
  }

  const judgeMap = new Map<string, typeof allClasses>();
  for (const cls of allClasses) {
    const judge = judgeNameOrUnsetLabel(cls.judgeName);
    const list = judgeMap.get(judge);
    if (list) list.push(cls);
    else judgeMap.set(judge, [cls]);
  }

  const judgeData = [...judgeMap.entries()].map(([judge, classes]) => {
    const rows = classes.map(cls => ({
      cls,
      counts: countRibbons(entriesByClass.get(cls.id) ?? []),
    }));
    const subtotal = rows.reduce((sum, r) => addRibbonCounts(sum, r.counts), emptyRibbonCounts());
    return { judge, rows, subtotal };
  });
  const grand = judgeData.reduce((sum, d) => addRibbonCounts(sum, d.subtotal), emptyRibbonCounts());

  const orgTitle = organization
    ? `${organization} ${getRegistrySportName(organization)}`
    : getRegistrySportName(organization);
  const trialLabel = trial
    ? formatTrialLabel({ name: trial.name, trialNumber: trial.trialNumber })
    : '';

  const header = (
    <tr>
      <th>Class</th>
      {PLACE_LABELS.map(label => (
        <th key={label}>{label}</th>
      ))}
      <th>Q</th>
      <th>Total</th>
    </tr>
  );

  return (
    <div className="report-page">
      <div className="report-header">
        <ReportBrand />
        <h1 className="report-title">{orgTitle} Ribbon Counts</h1>
        {showName && <p className="report-subtitle">{showName}</p>}
        {trial && (
          <p className="report-subtitle">
            {formatReportDate(trial.date)} {trialLabel}
          </p>
        )}
      </div>

      {judgeData.map(({ judge, rows, subtotal }) => (
        <div key={judge} className="stats-section">
          <div className="stats-section-header">{judge}</div>
          <table className="report-table">
            <thead>{header}</thead>
            <tbody>
              {rows.map(({ cls, counts }) => (
                <tr key={cls.id}>
                  <td>{[cls.element, cls.level, cls.section].filter(Boolean).join(' ')}</td>
                  <RibbonCells counts={counts} />
                </tr>
              ))}
              <tr className="total-row">
                <td>{judge} total</td>
                <RibbonCells counts={subtotal} />
              </tr>
            </tbody>
          </table>
        </div>
      ))}

      <table className="report-table">
        <thead>
          <tr>
            <th>All judges</th>
            {PLACE_LABELS.map(label => (
              <th key={label}>{label}</th>
            ))}
            <th>Q</th>
            <th>Total</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Ribbons to pack</td>
            <RibbonCells counts={grand} />
          </tr>
        </tbody>
      </table>

      <div className="stats-footer">
        Counted from recorded results: 1st to 4th place, and Q for a qualifying dog without a
        placement. Withdrawn, absent, excused, NQ and unscored dogs take no ribbon.
      </div>
    </div>
  );
};
