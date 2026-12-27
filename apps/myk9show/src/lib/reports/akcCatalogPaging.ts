import type { ReportEntry } from './types';
import { CATALOG_RESULT, resolveCatalogResult } from './catalogFields';
import { formatReportHandlerName } from './reportUtils';

/**
 * MYK9-3646: which dogs fit on each page of the AKC results catalog. Every page
 * carries the judge's initials line, so a logical page must never spill onto a
 * second sheet. The report is static markup with nothing to measure, so each
 * dog's height is estimated from how its text wraps, on the generous side.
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

/** Characters that fit each column, counted narrow so that wide text still fits. */
const CHARS = { registeredName: 38, wide: 40, person: 15, number: 15, call: 7, status: 40 };

/** Lines a text takes in a column `width` characters wide, breaking between words. */
function lines(text: string, width: number): number {
  let count = 1;
  let used = 0;
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = used === 0 ? word.length : used + 1 + word.length;
    if (next <= width) {
      used = next;
      continue;
    }
    if (used > 0) count += 1;
    count += Math.ceil(word.length / width) - 1;
    used = word.length % width || width;
  }
  return count;
}

function dogHeight(entry: ReportEntry): number {
  const result = resolveCatalogResult(entry);
  const reason = explainedReason(entry, result);
  const rows = [
    Math.max(
      lines(entry.registeredName ?? '', CHARS.registeredName),
      lines(entry.registrationNumber ?? '', CHARS.number),
      lines(entry.callName, CHARS.call)
    ),
    lines(entry.breed, CHARS.wide),
    Math.max(
      lines(entry.ownerName ?? '', CHARS.person),
      lines(entry.ownerAddress ?? '', CHARS.wide)
    ),
    lines(formatReportHandlerName(entry), CHARS.person),
    lines(reason ? `${akcStatusWords(result)}: ${reason}` : '', CHARS.status),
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
