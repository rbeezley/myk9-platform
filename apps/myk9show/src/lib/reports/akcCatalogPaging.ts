import type { ReportEntry } from './types';
import { textLines, type TextFace } from './arialTextLines';
import { CATALOG_RESULT, resolveCatalogResult } from './catalogFields';
import { formatReportHandlerName } from './reportUtils';

/**
 * MYK9-3646: which dogs fit on each page of the AKC results catalog. Every page
 * carries the judge's initials line, so a logical page must never spill onto a
 * second sheet. The report is static markup with nothing to measure, so each
 * dog's height is worked out from how its text wraps in the printed columns.
 */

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

export function akcStatusWords(result: string): string {
  return STATUS_WORDS[result] ?? '';
}

/** A reason is printed only for the two results the AKC catalog explains (§36). */
export function explainedReason(entry: ReportEntry, result: string): string {
  const explained = result === CATALOG_RESULT.EXCUSED || result === CATALOG_RESULT.DISQUALIFIED;
  return explained ? (entry.resultReason ?? '') : '';
}

/** Letter paper less margins, class header and footer, in CSS pixels. */
const PAGE_DOG_HEIGHT = 690;
const NOTICE_HEIGHT = 60;
/** A dog block with every field on one line, and each extra line of text. */
const DOG_HEIGHT = 112;
const LINE_HEIGHT = 17;

/**
 * The printed width of each `.akc-grid` column in CSS pixels: letter paper less
 * its margins and the report page's print padding (reportStyles), then the
 * column template (catalogStyles). A change to either changes these.
 */
const COLUMN = { registeredName: 347, wide: 357, narrow: 139, call: 72, status: 275 };

/** The faces `.akc-grid` prints in. */
const TEXT: TextFace = { size: 12.5 };
const CALL: TextFace = { size: 12.5, bold: true };
const STATUS: TextFace = { size: 13.5, bold: true };
const REASON: TextFace = { size: 10 };

const fieldLines = (text: string, width: number, face: TextFace = TEXT) =>
  textLines([[text, face]], width);

function dogHeight(entry: ReportEntry): number {
  const result = resolveCatalogResult(entry);
  const reason = explainedReason(entry, result);
  const rows = [
    Math.max(
      fieldLines(entry.registeredName ?? '', COLUMN.registeredName),
      fieldLines(entry.registrationNumber ?? '', COLUMN.narrow),
      fieldLines(entry.callName.toUpperCase(), COLUMN.call, CALL)
    ),
    fieldLines(entry.breed, COLUMN.wide),
    Math.max(
      fieldLines(entry.ownerName ?? '', COLUMN.narrow),
      fieldLines(entry.ownerAddress ?? '', COLUMN.wide)
    ),
    fieldLines(formatReportHandlerName(entry), COLUMN.narrow),
    // The status words and, smaller, their reason share one line box.
    textLines(
      [
        [akcStatusWords(result), STATUS],
        [reason ? `: ${reason}` : '', REASON],
      ],
      COLUMN.status
    ),
  ];
  return DOG_HEIGHT + rows.reduce((extra, count) => extra + (count - 1) * LINE_HEIGHT, 0);
}

/** Splits a class into pages; a class with no dogs still gets its one page. */
export function paginateAkcDogs(rows: ReportEntry[], noticeOnFirstPage: boolean): ReportEntry[][] {
  const pages: ReportEntry[][] = [[]];
  let room = PAGE_DOG_HEIGHT - (noticeOnFirstPage ? NOTICE_HEIGHT : 0);
  for (const entry of rows) {
    const height = dogHeight(entry);
    if (height > room && pages.at(-1)!.length > 0) {
      pages.push([]);
      room = PAGE_DOG_HEIGHT;
    }
    pages.at(-1)!.push(entry);
    room -= height;
  }
  return pages;
}
