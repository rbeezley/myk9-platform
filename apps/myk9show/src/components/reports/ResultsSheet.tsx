import React from 'react';
import type { ReportProps } from '@/lib/reports/types';
import {
  formatReportTime,
  sortByPlacement,
  sortByArmband,
  getPlacementText,
  isQualified,
  getOutcomeStatusText,
  buildReportOrgTitle,
} from '@/lib/reports/reportUtils';
import { formatArmbandDisplay } from '@/utils/armbandUtils';
import { savedTimeText as sharedSavedTimeText } from '@/lib/reports/savedTime';
import { listedReportEntries, tallyReportEntries } from '@/lib/reports/akcReportAccounting';
import { TrialInfoBox } from './TrialInfoBox';
import { ReportBrand } from './ReportBrand';

const savedTimeText = (seconds: number | null | undefined): string =>
  sharedSavedTimeText(seconds, formatReportTime);

export const ResultsSheet: React.FC<ReportProps> = ({
  showName,
  trial,
  classData,
  entries: allEntries,
  sortOrder,
  organization,
  activityType,
}) => {
  // MYK9-2719: list every dog the AKC XML lists and count the way it does.
  const entries = listedReportEntries(allEntries);
  const tallies = tallyReportEntries(entries);
  const sortedEntries = sortOrder === 'armband' ? sortByArmband(entries) : sortByPlacement(entries);

  // MYK9-2089: UKC runs only; AKC and ASCA classes carry none, so their sheet is unchanged.
  const showElementTime = entries.some(entry => entry.elementTimeSeconds != null);
  const orgTitle = buildReportOrgTitle(organization, activityType, classData?.element);

  return (
    <div className="report-page">
      <div className="report-header">
        <ReportBrand />
        <h1 className="report-title">
          {orgTitle} {classData?.resultsFinal ? 'Results' : 'Preliminary Results'}
        </h1>
        {showName && <p className="report-subtitle">{showName}</p>}
      </div>

      <TrialInfoBox trial={trial} classData={classData} />

      <table className="report-table">
        <thead>
          <tr>
            <th className="place-col">Place</th>
            <th className="armband-col">Armband</th>
            <th className="callname-col">Call Name</th>
            <th className="breed-col">Breed</th>
            <th className="handler-col">Handler</th>
            <th className="qualified-col">Qualified</th>
            <th className="faults-col">Faults</th>
            <th className="time-col">Time</th>
            {showElementTime && <th className="time-col">Element Time</th>}
          </tr>
        </thead>
        <tbody>
          {sortedEntries.map(entry => {
            const qualified = isQualified(entry);
            const statusText = getOutcomeStatusText(entry);
            return (
              <tr key={entry.id}>
                <td className="place-cell">{getPlacementText(entry)}</td>
                <td>{formatArmbandDisplay(entry.armband)}</td>
                <td>{entry.callName}</td>
                <td>{entry.breed}</td>
                <td>{entry.handler}</td>
                <td className={qualified ? 'qualified-text' : 'nq-text'}>{statusText}</td>
                <td className="faults-col">{entry.totalFaults ?? 0}</td>
                <td className="time-cell">{savedTimeText(entry.searchTimeSeconds)}</td>
                {showElementTime && (
                  <td className="time-cell">{savedTimeText(entry.elementTimeSeconds)}</td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>

      <div className="report-footer">
        <div className="footer-left">
          Class Entries: {tallies.numEntries}
          <span className="qualified-count">Starters: {tallies.numStarters}</span>
          <span className="qualified-count">Withdrawn: {tallies.numWithdrawals}</span>
          <span className="qualified-count">Qualified Entries: {tallies.numQualifying}</span>
        </div>
        <div className="footer-right">Page 1 of 1</div>
      </div>
    </div>
  );
};
