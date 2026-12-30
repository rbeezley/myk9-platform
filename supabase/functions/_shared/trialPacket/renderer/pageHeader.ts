/**
 * The top and bottom of every full-width packet page: the header (MYK9-3822) and the footer,
 * which carries the generation time beside the page number (MYK9-3820).
 */
import { armbandSortKey, compareArmbands, formatPacketArmband } from './armband.ts';
import type { PacketPdfDocument } from './buildEmergencyTrialPacketPdf.ts';
import { formatEmergencyPacketPageLabel } from './emergencyTrialPacket.ts';
import { formatPacketDateText } from './packetDateText.ts';
import { fitFontSize, fitTextToWidth } from './pdfText.ts';
import { judgeDetailLine } from './printedClassHeader.ts';
import type { EmergencyPacketEntry, EmergencyPacketPage } from './types.ts';

export const PAGE_WIDTH = 215.9;
const PAGE_HEIGHT = 279.4;
export const LEFT = 14;
export const RIGHT = PAGE_WIDTH - 14;
const WIDTH = RIGHT - LEFT;
/** The red snapshot marker and the small form name share this line. */
const TOP_LINE_Y = 10;
const TITLE_Y = 19;

/**
 * Every page's footer (page label, generation time, "Page N of M") is fixed here regardless
 * of kind. Exported so pagination's row-count arithmetic can be checked against the SAME
 * number the footer is actually drawn at.
 */
export const PAGE_FOOTER_Y_MM = PAGE_HEIGHT - 8;
const FOOTER_LINE_HEIGHT = 3.2;

export function formatGeneratedAt(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  // Newer ICU puts a narrow no-break space before AM/PM, which the PDF font cannot draw.
  return date
    .toLocaleString('en-US', {
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      // Two copies built in the same minute must still be told apart.
      second: '2-digit',
      timeZoneName: 'short',
    })
    .replace(/\s/g, ' ');
}

/**
 * The page label in the room the right-hand side leaves, one or two lines. The show name gives
 * way first; a class too long to share a line with it takes the second line, because the day,
 * ring and class are what tell a loose page from its neighbours.
 */
function footerLabel(doc: PacketPdfDocument, page: EmergencyPacketPage, width: number): string[] {
  // Only the date is reformatted; a show or class name is printed as written.
  const context = { ...page.context, trialDate: formatPacketDateText(page.context.trialDate) };
  const label = formatEmergencyPacketPageLabel({ ...page, context });
  if (doc.getTextWidth(label) <= width) return [label];
  const rest = formatEmergencyPacketPageLabel({ ...page, context: { ...context, showName: '' } });
  const showWidth = width - doc.getTextWidth(` · ${rest}`);
  if (showWidth >= doc.getTextWidth('MMMMMM')) {
    return [`${fitTextToWidth(doc, context.showName, showWidth)} · ${rest}`];
  }
  // The upper line has no page number beside it, so it gets the whole page width.
  return [fitTextToWidth(doc, rest, WIDTH), fitTextToWidth(doc, context.showName, width)];
}

export function addPageFrame(
  doc: PacketPdfDocument,
  page: EmergencyPacketPage,
  totalPages: number
): void {
  // Empty when the model was built with `snapshotMarker: false` (the Reports
  // path) — draw nothing at all rather than an empty red banner.
  if (page.marker) {
    doc.setTextColor(153, 27, 27);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text(page.marker, LEFT, TOP_LINE_Y);
  }

  doc.setTextColor(25, 25, 25);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  const right = `Generated ${formatGeneratedAt(page.generatedAt)} · Page ${page.pageNumber} of ${totalPages}`;
  const labelWidth = WIDTH - doc.getTextWidth(right) - 4;
  const label = footerLabel(doc, page, labelWidth);
  label.forEach((line, index) => {
    const above = (label.length - 1 - index) * FOOTER_LINE_HEIGHT;
    doc.text(line, LEFT, PAGE_FOOTER_Y_MM - above);
  });
  doc.text(right, RIGHT, PAGE_FOOTER_Y_MM, { align: 'right' });
}

/** A catalog, certification or recovery page's context line, and where its content starts. */
const PLAIN_DETAIL_Y = 26;
const PLAIN_CONTENT_Y = 34;
const DETAIL_LINE_HEIGHT = 5;
/**
 * Row batching is fixed in the MODEL, so it cannot react to a taller header —
 * every extra header line eats the table's space. The ceiling is therefore set by
 * how much slack each kind's batch leaves above the 271.4mm footer:
 *
 *   catalog        24 rows + header row = 225mm. It gets exactly one line. It carries no
 *                  time limit, so nothing safety-critical is at stake in the truncation.
 *   check-in,      `classHeaderMaxTableTop` below (57.5mm). Check-in is 21 rows x 10mm,
 *   score          ending at 267.5mm; five 40mm score blocks end at 257.5mm.
 *
 * If a batch size or a header size changes, re-derive these.
 */
const MAX_DETAIL_LINES = 4;
const CATALOG_MAX_DETAIL_LINES = 1;

/**
 * For the pages with a plain title; class pages budget their lines in `addClassHeader`.
 * Exported so the ceiling is pinned by a test, not just a comment.
 */
export function maxDetailLinesForKind(kind: EmergencyPacketPage['kind']): number {
  return kind === 'catalog' ? CATALOG_MAX_DETAIL_LINES : MAX_DETAIL_LINES;
}

/** The class header (check-in and scoresheet): sizes read at arm's length. */
const CLASS_MAX_PT = 22;
const CLASS_MIN_PT = 16;
/** A class too long for one line at the smallest size wraps onto a second. */
const CLASS_LINE_HEIGHT = 6.5;
const SHEET_COUNT_PT = 14;
const SHEET_COUNT_WIDTH = 20;
const TRIAL_PT = 13;
const TRIAL_Y = 26.5;
const TRIAL_LINE_HEIGHT = 5.5;
const TRIAL_MAX_LINES = 2;
const CLASS_DETAIL_PT = 11;
/** One line of ring, armbands, hides and distractions, then up to two of max times. */
const CLASS_DETAIL_MAX_LINES = 3;
const TABLE_GAP = 4;

export const classHeaderMaxTableTop =
  TRIAL_Y +
  CLASS_LINE_HEIGHT +
  (TRIAL_MAX_LINES - 1) * TRIAL_LINE_HEIGHT +
  CLASS_DETAIL_MAX_LINES * DETAIL_LINE_HEIGHT +
  TABLE_GAP;

/**
 * Lay out context lines under a title, using the font already set.
 *
 * The time limit is the one item here a judge cannot reconstruct from the rest
 * of the page, so it gets its own line and is never the thing that gets cut.
 */
export function layoutDetailLines(
  doc: PacketPdfDocument,
  identityParts: Array<string | undefined>,
  timeLimitLabel: string | undefined,
  maxLines: number = MAX_DETAIL_LINES
): string[] {
  const limitLines = timeLimitLabel
    ? (doc.splitTextToSize(timeLimitLabel, WIDTH) as string[]).slice(0, 2)
    : [];
  const identity = identityParts.filter(Boolean).join(' · ');
  let identityLines = identity ? (doc.splitTextToSize(identity, WIDTH) as string[]) : [];

  const identityBudget = Math.max(1, maxLines - limitLines.length);
  if (identityLines.length > identityBudget) {
    identityLines = identityLines.slice(0, identityBudget);
    const last = identityBudget - 1;
    // `fitTextToWidth` marks truncation with '...'; match the rest of the file.
    identityLines[last] = fitTextToWidth(doc, `${identityLines[last]}...`, WIDTH);
  }

  return [...identityLines, ...limitLines];
}

/**
 * The min/max armband on THIS page, not the whole class — a continuation page is a
 * separate sheet of paper and must be identifiable by armband range on its own.
 */
function formatArmbandRange(entries: readonly EmergencyPacketEntry[]): string | undefined {
  // Only ASSIGNED armbands can identify a page, so drop the ones with no
  // sortable number -- a page of nothing but unassigned dogs gets no range
  // at all, which is honest rather than a confident falsehood on paper.
  //
  // The endpoints print their LABELS, not their sort keys, so a page running
  // 12 through 12A reads "Armbands 12-12A" and matches the rows below it
  // (MYK9-243).
  const sortable = entries
    .filter(entryItem => armbandSortKey(entryItem.armband) !== null)
    .sort((a, b) => compareArmbands(a.armband, b.armband));
  if (sortable.length === 0) return undefined;
  const min = formatPacketArmband(sortable[0].armband);
  const max = formatPacketArmband(sortable[sortable.length - 1].armband);
  return min === max ? `Armband ${min}` : `Armbands ${min}–${max}`;
}

/** A class page: the class is the biggest text, so a stack can be sorted at a glance. */
function addClassHeader(doc: PacketPdfDocument, page: EmergencyPacketPage): number {
  const { context } = page;
  const [, formName = page.title, sheetCount] =
    /^(.*?)(?: (\(\d+\/\d+\)))?$/.exec(page.title) ?? [];
  doc.setTextColor(20, 20, 20);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(formName, RIGHT, TOP_LINE_Y, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  const classWidth = WIDTH - (sheetCount ? SHEET_COUNT_WIDTH : 0);
  const classText = context.classLabel ?? '';
  fitFontSize(doc, classText, classWidth, CLASS_MAX_PT, CLASS_MIN_PT);
  let classLines = [classText];
  if (doc.getTextWidth(classText) > classWidth) {
    const [first = '', ...others] = doc.splitTextToSize(classText, classWidth) as string[];
    classLines = [first, fitTextToWidth(doc, others.join(' '), classWidth)];
  }
  classLines.forEach((line, index) => {
    doc.text(line, LEFT, TITLE_Y + index * CLASS_LINE_HEIGHT);
  });
  const wrapOffset = (classLines.length - 1) * CLASS_LINE_HEIGHT;
  if (sheetCount) {
    const after = LEFT + doc.getTextWidth(classLines[0] ?? '') + 3;
    doc.setFontSize(SHEET_COUNT_PT);
    doc.text(sheetCount, after, TITLE_Y);
  }

  doc.setFontSize(TRIAL_PT);
  const trialLines = layoutDetailLines(
    doc,
    [
      context.trialLabel,
      formatPacketDateText(context.trialDate),
      judgeDetailLine(context.judgeName),
    ],
    undefined,
    TRIAL_MAX_LINES
  );
  trialLines.forEach((line, index) => {
    doc.text(line, LEFT, TRIAL_Y + wrapOffset + index * TRIAL_LINE_HEIGHT);
  });
  let y = TRIAL_Y + wrapOffset + (trialLines.length - 1) * TRIAL_LINE_HEIGHT;

  // Hides and distractions belong to the SCOREsheet specifically, and print
  // nothing at all when not configured, never a confident "Hides: 0".
  const isScoreRecording = page.kind === 'score-recording';
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(CLASS_DETAIL_PT);
  const details = layoutDetailLines(
    doc,
    [
      context.ringLabel,
      isScoreRecording ? formatArmbandRange(page.entries) : undefined,
      isScoreRecording && context.numHides != null ? `Hides: ${context.numHides}` : undefined,
      isScoreRecording && context.distractionCount != null
        ? `Distractions: ${context.distractionCount}`
        : undefined,
    ],
    context.timeLimitLabel,
    CLASS_DETAIL_MAX_LINES
  );
  for (const line of details) {
    y += DETAIL_LINE_HEIGHT;
    doc.text(line, LEFT, y);
  }
  return y + TABLE_GAP;
}

/** Draws the page header and returns where the content starts. */
export function addTitle(doc: PacketPdfDocument, page: EmergencyPacketPage): number {
  if (page.kind === 'check-in' || page.kind === 'score-recording') return addClassHeader(doc, page);
  doc.setTextColor(20, 20, 20);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.text(page.title, LEFT, TITLE_Y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  const { context } = page;
  const detailLines = layoutDetailLines(
    doc,
    [
      context.trialLabel,
      formatPacketDateText(context.trialDate),
      context.ringLabel,
      context.classLabel,
      judgeDetailLine(context.judgeName),
    ],
    context.timeLimitLabel,
    maxDetailLinesForKind(page.kind)
  );
  detailLines.forEach((line, index) => {
    doc.text(line, LEFT, PLAIN_DETAIL_Y + index * DETAIL_LINE_HEIGHT);
  });
  return PLAIN_CONTENT_Y + (detailLines.length - 1) * DETAIL_LINE_HEIGHT;
}
