import React from 'react';
import type { ReportEntry } from '@/lib/reports/types';
import {
  CATALOG_RAN_RESULTS,
  CATALOG_RESULT,
  catalogPlacement,
  catalogRows,
  countCatalogClass,
  formatCatalogDate,
  resolveCatalogResult,
} from '@/lib/reports/catalogFields';
import { formatReportHandlerName, formatReportTime } from '@/lib/reports/reportUtils';
import { formatArmbandDisplay } from '@/utils/armbandUtils';
import { savedTimeText } from '@/lib/reports/savedTime';

export interface AkcMarkedCatalogClassData {
  id: string;
  trialDate: string;
  trialLabel: string;
  eventNumber?: string | undefined;
  element: string;
  level: string;
  section: string;
  judgeName?: string | undefined;
  /** Maximum time per area, in area order. */
  timeLimits: ReadonlyArray<number | null | undefined>;
  /** Already sorted by the host report's sort order. */
  entries: ReportEntry[];
}

/** How many dog blocks fit a letter page under the class header. */
const DOGS_PER_PAGE = 6;
/** A reason this long wraps to more lines, so its block takes more of the page. */
const LONG_REASON_LENGTH = 90;

const STATUS_WORDS: Readonly<Record<string, string>> = {
  [CATALOG_RESULT.QUALIFIED]: 'Qualified',
  [CATALOG_RESULT.NOT_QUALIFIED]: 'NQ',
  [CATALOG_RESULT.ABSENT]: 'Absent',
  [CATALOG_RESULT.EXCUSED]: 'Excused',
  [CATALOG_RESULT.DISQUALIFIED]: 'Disqualified',
  [CATALOG_RESULT.WITHDRAWN_IN_SEASON]: 'Withdrawn (AIS)',
  [CATALOG_RESULT.WITHDRAWN_JUDGE_CHANGE]: 'Withdrawn (AJC)',
  [CATALOG_RESULT.WITHDRAWN]: 'Withdrawn (WD)',
};

const SEX_WORDS: Readonly<Record<string, string>> = { male: 'Male', female: 'Female' };

/** A reason is printed only for the two results the AKC catalog explains (§36). */
function explainedReason(entry: ReportEntry, result: string): string {
  const explained = result === CATALOG_RESULT.EXCUSED || result === CATALOG_RESULT.DISQUALIFIED;
  return explained ? (entry.resultReason ?? '') : '';
}

/** 180 -> "03:00". */
function formatMaxTime(seconds: number): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}`;
}

/** Splits a class into pages; a class with no dogs still gets its one page. */
function paginate(rows: ReportEntry[], capacity: number): ReportEntry[][] {
  const pages: ReportEntry[][] = [[]];
  let used = 0;
  for (const entry of rows) {
    const long = explainedReason(entry, resolveCatalogResult(entry)).length > LONG_REASON_LENGTH;
    const size = long ? 1.5 : 1;
    if (used + size > capacity && used > 0) {
      pages.push([]);
      used = 0;
    }
    pages.at(-1)!.push(entry);
    used += size;
  }
  return pages;
}

/** One dog, laid out as the AKC-provided results catalog prints it. */
const DogBlock: React.FC<{ entry: ReportEntry }> = ({ entry }) => {
  const result = resolveCatalogResult(entry);
  const ran = CATALOG_RAN_RESULTS.has(result);
  const qualified = result === CATALOG_RESULT.QUALIFIED;
  const reason = explainedReason(entry, result);
  const statusClass = qualified ? 'qualified-text' : 'nq-text';

  return (
    <div className="akc-dog" data-testid="akc-dog">
      <div className="akc-place">{catalogPlacement(entry) || result}</div>
      <div className="akc-grid">
        <span className="akc-armband">{formatArmbandDisplay(entry.armband)}</span>
        <span>{entry.registrationNumber ?? ''}</span>
        <span className="akc-wide">{entry.registeredName ?? ''}</span>
        <span className="akc-call">{entry.callName}</span>

        <span className="akc-label">DOB:</span>
        <span>{formatCatalogDate(entry.dateOfBirth)}</span>
        <span>{SEX_WORDS[entry.sex ?? ''] ?? ''}</span>
        <span className="akc-wide">{entry.breed}</span>

        <span className="akc-label">Owner:</span>
        <span className="akc-person">{entry.ownerName ?? ''}</span>
        <span />
        <span className="akc-wide">
          {entry.ownerAddress ??
            (entry.ownerAddressMissing ? (
              <strong className="akc-flag">No address on file</strong>
            ) : null)}
        </span>

        <span className="akc-label">Handler:</span>
        <span className="akc-person">{formatReportHandlerName(entry)}</span>
        <span />
        {/* Left to write in: a show secretary may not read junior handler numbers (MYK9-664). */}
        <span className="akc-label">JH #:</span>
        <span className="akc-label akc-faults">Faults</span>

        <span className={`akc-status ${statusClass}`}>
          {STATUS_WORDS[result] ?? ''}
          {reason ? <span className="akc-reason">: {reason}</span> : null}
        </span>
        <span className="akc-time">
          <span className="akc-label">Time:</span>{' '}
          {ran ? savedTimeText(entry.searchTimeSeconds, formatReportTime) : ''}
        </span>
        <span className="akc-faults">{ran ? (entry.totalFaults ?? '') : ''}</span>
      </div>
    </div>
  );
};

interface PageProps {
  data: AkcMarkedCatalogClassData;
  counts: ReturnType<typeof countCatalogClass>;
  rows: ReportEntry[];
  title: string;
  clubName: string;
  notice?: string | undefined;
  page: number;
  pageCount: number;
}

const ResultsPage: React.FC<PageProps> = ({
  data,
  counts,
  rows,
  title,
  clubName,
  notice,
  page,
  pageCount,
}) => {
  const facts: Array<Array<[string, string]>> = [
    [
      ['Trial Date', data.trialDate],
      ['Trial #', data.trialLabel],
      ['Judge', data.judgeName ?? ''],
    ],
    [
      ['Element', data.element],
      ['Level', data.level],
      ['Section', data.section || '-'],
    ],
    data.timeLimits.flatMap((seconds, area): Array<[string, string]> => {
      if (seconds != null) return [[`Max Time ${area + 1}`, formatMaxTime(seconds)]];
      return area === 0 ? [['Max Time 1', '']] : [];
    }),
  ];
  const totals: Array<[string, number]> = [
    ['Entered', counts.entries],
    ['Started', counts.competing],
    ['Qualified', counts.qualifying],
    ['Withdrawn', counts.withdrawn],
  ];

  return (
    <section className="report-page akc-page">
      {notice ? (
        <p className="catalog-notice" role="alert">
          {notice}
        </p>
      ) : null}
      <header className="akc-head">
        <div className="report-logo">myK9Show</div>
        <h1>{title}</h1>
      </header>
      <div className="akc-club">
        <span>{clubName}</span>
        <span>{data.eventNumber ?? ''}</span>
      </div>
      <div className="akc-facts">
        {facts.map((column, index) => (
          <dl key={index}>
            {column.map(([label, value]) => (
              <div key={label} className="akc-fact">
                <dt>{label}:</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        ))}
      </div>
      <div className="akc-body">
        <dl className="akc-totals">
          {totals.map(([label, value]) => (
            <div key={label} className="akc-total">
              <dt>{label}:</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        {rows.length === 0 ? (
          <p className="catalog-empty">No results for this class.</p>
        ) : (
          rows.map(entry => <DogBlock key={entry.id} entry={entry} />)
        )}
      </div>
      {/* The judge initials every page of the marked catalog (AKC Ch.3 §37). */}
      <footer className="akc-foot">
        <span>
          Judge <strong>{data.judgeName ?? ''}</strong>
        </span>
        <span>
          Initials <span className="akc-initials" />
        </span>
        <span className="akc-page-number">
          Page {page} of {pageCount}
        </span>
      </footer>
    </section>
  );
};

/**
 * The AKC results catalog (MYK9-3646), a copy of the AKC-provided layout in
 * docs/mySWT/result_catalog.png: each class starts a page, every page repeats
 * the class header and ends with the judge's initials line, and pages are
 * numbered across the whole report.
 */
export const AkcResultsPages: React.FC<{
  classes: AkcMarkedCatalogClassData[];
  title: string;
  clubName: string;
  notice?: string | undefined;
}> = ({ classes, title, clubName, notice }) => {
  const pages = classes.flatMap(data => {
    const rows = catalogRows(data.entries);
    const counts = countCatalogClass(rows);
    // The notice sits on the first page only and takes about one dog's room.
    return paginate(rows, notice ? DOGS_PER_PAGE - 1 : DOGS_PER_PAGE).map(pageRows => ({
      data,
      counts,
      rows: pageRows,
    }));
  });

  return (
    <>
      {pages.map((pageData, index) => (
        <ResultsPage
          key={`${pageData.data.id}-${index}`}
          {...pageData}
          title={title}
          clubName={clubName}
          notice={index === 0 ? notice : undefined}
          page={index + 1}
          pageCount={pages.length}
        />
      ))}
    </>
  );
};
