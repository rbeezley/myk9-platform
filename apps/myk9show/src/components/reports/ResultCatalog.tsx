import React from 'react';
import type { ReportProps, ReportEntry } from '@/lib/reports/types';
import {
  formatReportTime,
  formatReportHandlerName,
  sortByPlacement,
  sortByArmband,
  sortByHandler,
  isValidSection,
  getOutcomeStatusText,
  isQualified,
} from '@/lib/reports/reportUtils';
import { formatArmbandDisplay } from '@/utils/armbandUtils';
import { formatTrialLabel } from '@myk9/core';
import { getRegistrySportName, resolveConfiguredRegistryId } from '@/features/registries';
import { sortClassesForCatalog } from '@/lib/reports/catalogClassOrder';
import { savedTimeText } from '@/lib/reports/savedTime';
import { catalogRows, countCatalogClass, formatCatalogDate } from '@/lib/reports/catalogFields';
import { AkcResultsPages } from './AkcResultsCatalog';
import { ReportBrand } from './ReportBrand';

function trialHeading(
  trial: { name?: string | undefined; trialNumber: string; date: string } | undefined
): string {
  if (!trial) return '';
  const label = formatTrialLabel({ name: trial.name, trialNumber: trial.trialNumber });
  const date = formatCatalogDate(trial.date);
  return date ? `${label} — ${date}` : label;
}

/** The heading line the non-AKC layout prints above a class. */
function ClassHeading({
  trialHeading,
  className,
}: {
  trialHeading?: string | undefined;
  className: string;
}) {
  return (
    <>
      {trialHeading ? `${trialHeading} — ` : ''}
      {className}
    </>
  );
}

/**
 * INTENT: on an AKC show the Result Catalog copies the AKC-provided results
 * catalog (MYK9-3646, docs/mySWT/result_catalog.png) and is still the marked
 * catalog of Scent Work Regulations Ch.3 §36-37: the judge does not sign and
 * date each class; EVERY printed page carries a line for the judge's initials.
 * The secretary gets the "Collect judge's initials" action from the show-map
 * wrap-up; that action opens this report. Owner-approved (MYK9-1009).
 */
export const ResultCatalog: React.FC<ReportProps> = ({
  showName,
  organization,
  showDates,
  allClasses = [],
  allTrials = [],
  catalogProfilesReadComplete = true,
  clubName,
  entries,
  sortOrder,
}) => {
  if (entries.length === 0) {
    return (
      <div className="report-page">
        <p className="catalog-empty">No results found.</p>
      </div>
    );
  }

  // Group entries by classId
  const entriesByClass = new Map<string, ReportEntry[]>();
  for (const entry of entries) {
    const key = entry.classId ?? 'unknown';
    if (!entriesByClass.has(key)) entriesByClass.set(key, []);
    entriesByClass.get(key)!.push(entry);
  }

  function sortClassEntries(classEntries: ReportEntry[]): ReportEntry[] {
    if (sortOrder === 'armband') return sortByArmband(classEntries);
    if (sortOrder === 'handler') return sortByHandler(classEntries);
    return sortByPlacement(classEntries); // default: 'placement'
  }

  // A class takes its trial's registry; a trial with none falls back to the
  // show's organization, then to AKC (the same default the mapper uses).
  // A show never mixes registries (MYK9-490), so the layout is chosen per show.
  function classRegistry(trialId: string) {
    const trial = allTrials.find(item => item.id === trialId);
    return resolveConfiguredRegistryId(trial?.registryId ?? organization) ?? 'AKC';
  }

  const showIsAkc =
    allClasses.length > 0 && allClasses.every(cls => classRegistry(cls.trialId) === 'AKC');
  const sortedClasses = sortClassesForCatalog(
    allClasses,
    allTrials,
    classRegistry(allClasses[0]?.trialId ?? '')
  );

  // Every class is headed with its trial, date and section, so a multi-trial
  // show is unambiguous (same convention as the Show Catalog and Judge's Schedule).
  function classHeading(cls: (typeof allClasses)[number]) {
    return {
      trialHeading: trialHeading(allTrials.find(item => item.id === cls.trialId)),
      className: [cls.element, cls.level, isValidSection(cls.section) ? cls.section : '']
        .filter(Boolean)
        .join(' '),
    };
  }
  const orgTitle = organization
    ? `${organization} ${getRegistrySportName(organization)}`
    : getRegistrySportName(organization);

  if (showIsAkc) {
    return (
      <AkcResultsPages
        title={`${orgTitle} Results`}
        clubName={clubName || showName}
        notice={
          catalogProfilesReadComplete
            ? undefined
            : 'Owner addresses, dates of birth and sex could not be loaded. Reprint when online before sending to AKC.'
        }
        classes={sortedClasses.map(cls => {
          const trial = allTrials.find(item => item.id === cls.trialId);
          return {
            id: cls.id,
            trialDate: formatCatalogDate(trial?.date),
            trialLabel: trial
              ? formatTrialLabel({ name: trial.name, trialNumber: trial.trialNumber })
              : '',
            eventNumber: trial?.eventNumber,
            element: cls.element,
            level: cls.level,
            section: isValidSection(cls.section) ? cls.section! : '',
            judgeName: cls.judgeName,
            timeLimits: [
              cls.timeLimitSeconds,
              cls.timeLimitArea2Seconds,
              cls.timeLimitArea3Seconds,
            ],
            entries: sortClassEntries(entriesByClass.get(cls.id) ?? []),
          };
        })}
      />
    );
  }

  return (
    <div className="report-page">
      <div className="report-header">
        <ReportBrand />
        <h1 className="report-title">{orgTitle} Show Results</h1>
        {showName && <p className="report-subtitle">{showName}</p>}
        {showDates && <p className="report-subtitle">{showDates}</p>}
      </div>

      {sortedClasses.map(cls => {
        const classEntries = sortClassEntries(catalogRows(entriesByClass.get(cls.id) ?? []));
        const counts = countCatalogClass(classEntries);

        return (
          <div key={cls.id} className="catalog-class-section">
            <h2 className="catalog-class-header">
              <ClassHeading {...classHeading(cls)} />
            </h2>
            {classEntries.length === 0 ? (
              <p className="catalog-empty">No results for this class.</p>
            ) : (
              <>
                <table className="report-table">
                  <thead>
                    <tr>
                      <th>Place</th>
                      <th>Armband</th>
                      <th>Call Name</th>
                      <th>Breed</th>
                      <th>Reg. number</th>
                      <th>Handler</th>
                      <th>Q</th>
                      <th>Time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {classEntries.map(entry => {
                      const qualified = isQualified(entry);
                      const statusText = getOutcomeStatusText(entry);
                      const placement =
                        entry.finalPlacement && entry.finalPlacement < 9000
                          ? entry.finalPlacement
                          : '';
                      return (
                        <tr key={entry.id}>
                          <td>{placement}</td>
                          <td>{formatArmbandDisplay(entry.armband)}</td>
                          <td>{entry.callName}</td>
                          <td>{entry.breed}</td>
                          <td>{entry.registrationNumber ?? ''}</td>
                          <td>{formatReportHandlerName(entry)}</td>
                          <td className={qualified ? 'qualified-text' : 'nq-text'}>{statusText}</td>
                          <td>{savedTimeText(entry.searchTimeSeconds, formatReportTime)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <p className="catalog-class-summary">
                  Entries: {counts.entries} · Starters: {counts.competing} · Withdrawn:{' '}
                  {counts.withdrawn} · Qualified: {counts.qualifying}
                </p>
                {/*
                  INTENT: outside AKC each class section still ends with a judge
                  signature + date line; UKC/ASCA sign-off is unchanged by MYK9-1009.
                */}
                <div className="form-signature-section catalog-class-signature">
                  <div className="signature-line">
                    <span className="signature-label">Judge&apos;s Signature:</span>
                    <span className="signature-blank" />
                  </div>
                  <div className="signature-line">
                    <span className="signature-label">Date:</span>
                    <span className="signature-blank" />
                  </div>
                </div>
              </>
            )}
          </div>
        );
      })}

      <div className="report-footer">
        <div className="footer-right">Generated by myK9Show</div>
      </div>
    </div>
  );
};
