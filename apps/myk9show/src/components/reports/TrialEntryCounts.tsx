import React from 'react';
import { getRegistrySportName } from '@/features/registries';
import { formatTrialLabel } from '@myk9/core';
import { liveReportEntries } from '@/lib/reports/akcReportAccounting';
import type { ReportProps } from '@/lib/reports/types';
import { countUniqueDogs } from '@/lib/reports/countUniqueDogs';
import { formatReportDate } from '@/lib/reports/reportUtils';
import { ReportBrand } from './ReportBrand';

type ClassGroup = { level: string; section: string; count: number };

export const TrialEntryCounts: React.FC<ReportProps> = ({
  showName,
  organization,
  trial,
  entries: allEntries,
}) => {
  const entries = liveReportEntries(allEntries);
  // Group entries by element → (level, section)
  const elementMap = new Map<string, Map<string, ClassGroup>>();
  for (const entry of entries) {
    const element = entry.classElement ?? 'Unknown';
    const level = entry.classLevel ?? '';
    const section = entry.classSection ?? '';
    const key = `${level}||${section}`;
    if (!elementMap.has(element)) elementMap.set(element, new Map());
    const classMap = elementMap.get(element)!;
    if (!classMap.has(key)) classMap.set(key, { level, section, count: 0 });
    classMap.get(key)!.count += 1;
  }

  const uniquePeople = new Set(entries.map(e => e.handler)).size;
  const uniqueDogs = countUniqueDogs(entries);
  const orgTitle = organization
    ? `${organization} ${getRegistrySportName(organization)}`
    : getRegistrySportName(organization);
  const trialLabel = trial
    ? formatTrialLabel({ name: trial.name, trialNumber: trial.trialNumber })
    : 'Trial';
  const trialDate = trial ? formatReportDate(trial.date) : '';

  return (
    <div className="report-page">
      <div className="report-header">
        <ReportBrand />
        <h1 className="report-title">{orgTitle} Entry Counts</h1>
        {showName && <p className="report-subtitle">{showName}</p>}
        {trialDate && <p className="report-subtitle">{trialDate}</p>}
        <p className="report-subtitle">{trialLabel} Entry Counts</p>
      </div>

      {[...elementMap.entries()].map(([element, classMap]) => {
        const elementTotal = [...classMap.values()].reduce((s, g) => s + g.count, 0);
        return (
          <div key={element} className="stats-section">
            <div className="stats-section-header">{element}</div>
            <table className="report-table">
              <thead>
                <tr>
                  <th>Level</th>
                  <th>Section</th>
                  <th>Entries</th>
                </tr>
              </thead>
              <tbody>
                {[...classMap.entries()].map(([key, group]) => (
                  <tr key={key}>
                    <td>{group.level}</td>
                    <td>{group.section}</td>
                    <td>{group.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="stats-element-total">
              {element} Element Total: {elementTotal}
            </div>
          </div>
        );
      })}

      <div className="stats-footer">
        Trial Entry Total: {entries.length} &nbsp;&nbsp; People: {uniquePeople} &nbsp;&nbsp; Dogs:{' '}
        {uniqueDogs}
      </div>
    </div>
  );
};
