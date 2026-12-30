import type { ReportEntry } from './types';
import { textLines } from './arialTextLines';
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
 * The printed width of each `.akc-grid` column (catalogStyles) in CSS pixels, on
 * letter paper less its margins. A column change there changes these.
 */
const COLUMN = { registeredName: 385, wide: 395, narrow: 139, call: 72, status: 275 };

/** Font sizes `.akc-grid` prints in. */
const TEXT = { size: 12.5 };
const CALL = { size: 12.5, bold: true };

/** The status words and, in smaller italic, their reason share one line box. */
function statusLines(words: string, reason: string): number {
  if (!reason) return 1;
  return textLines(`${words}: ${reason}`, COLUMN.status, { size: 13.5 });
}

function dogHeight(entry: ReportEntry): number {
  const result = resolveCatalogResult(entry);
  const reason = explainedReason(entry, result);
  const rows = [
    Math.max(
      textLines(entry.registeredName ?? '', COLUMN.registeredName, TEXT),
      textLines(entry.registrationNumber ?? '', COLUMN.narrow, TEXT),
      textLines(entry.callName.toUpperCase(), COLUMN.call, CALL)
    ),
    textLines(entry.breed, COLUMN.wide, TEXT),
    Math.max(
      textLines(entry.ownerName ?? '', COLUMN.narrow, TEXT),
      textLines(entry.ownerAddress ?? '', COLUMN.wide, TEXT)
    ),
    textLines(formatReportHandlerName(entry), COLUMN.narrow, TEXT),
    statusLines(akcStatusWords(result), reason),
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
