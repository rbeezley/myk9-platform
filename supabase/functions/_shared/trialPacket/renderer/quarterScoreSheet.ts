/**
 * The quarter-sheet score sheet (MYK9-3648): four dogs on a portrait letter page, one to a
 * quarter, so the sheets can be cut apart. Layout follows `docs/mySWT/scoresheet_quarter.png`.
 */
import { formatPacketArmband } from './armband.ts';
import type { PacketPdfDocument } from './buildEmergencyTrialPacketPdf.ts';
import { formatPacketDateText } from './packetDateText.ts';
import { fitFontSize, fitTextToWidth } from './pdfText.ts';
import { judgeDetailLine } from './printedClassHeader.ts';
import { resolveScoresheetConfig, type ScoresheetRegistryConfig } from './scoresheetConfig.ts';
import type { EmergencyPacketEntry, EmergencyPacketPage } from './types.ts';

export const QUARTER_SHEETS_PER_PAGE = 4;

const QUARTER_WIDTH_MM = 215.9 / 2;
const QUARTER_HEIGHT_MM = 279.4 / 2;
/** Clear of a desktop printer's unprintable edge. */
const MARGIN_MM = 6.5;
const WIDTH_MM = QUARTER_WIDTH_MM - 2 * MARGIN_MM;
const LEFT_COLUMN_MM = 42;
const COLUMN_GAP_MM = 2;

const TITLE_HEIGHT_MM = 4.5;
/** The app's name, where the reference prints its logo. */
const BRAND_WIDTH_MM = 25;
const DOG_HEIGHT_MM = 21;
const CLASS_HEIGHT_MM = 27.5;
const RESULTS_HEIGHT_MM = 43;
const REASONS_HEIGHT_MM = 26;
const QUALIFIED_HEIGHT_MM = 13;
const BLOCK_GAP_MM = 1.2;
const LINE_MM = 3.9;
/** The class line, the largest thing in the class block (MYK9-3822). */
const CLASS_MAX_PT = 13;
const CLASS_MIN_PT = 9;
const CLASS_BASELINE_MM = 5.5;
const AFTER_CLASS_MM = 4.5;

/**
 * A time for each area the class searches, each written on underlines as minutes, seconds and
 * hundredths. No total: the app adds the areas (MYK9-3821).
 */
const MAX_TIME_ROWS = 5;
/** Fewer areas than this keep this row height rather than stretching. */
const MIN_TIME_ROW_SLOTS = 3;
/** Under each underline, for its MM, SS or TT label. */
const TIME_LABEL_MM = 3;
const TIME_AREA_LABEL_MM = 12;
const TIME_SEGMENTS = [
  { label: 'MM', width: 10 },
  { label: 'SS', width: 11.5 },
  { label: 'TT', width: 11.5 },
] as const;
const TIME_MARK_GAP_MM = 3;

function box(doc: PacketPdfDocument, x: number, y: number, w: number, h: number): void {
  doc.setDrawColor(60, 60, 60);
  doc.rect(x, y, w, h);
}

function text(
  doc: PacketPdfDocument,
  value: string,
  x: number,
  y: number,
  size: number,
  maxWidth: number,
  style: 'normal' | 'bold' = 'normal'
): void {
  doc.setFont('helvetica', style);
  doc.setFontSize(size);
  doc.text(fitTextToWidth(doc, value, maxWidth), x, y);
}

function renderDog(doc: PacketPdfDocument, entry: EmergencyPacketEntry, x: number, y: number) {
  box(doc, x, y, WIDTH_MM, DOG_HEIGHT_MM);
  const armbandWidth = 27;
  const armbandX = x + WIDTH_MM - armbandWidth - 1.5;
  const nameWidth = WIDTH_MM - armbandWidth - 6;
  text(doc, entry.callName.toUpperCase(), x + 2, y + 6, 13, nameWidth, 'bold');
  text(doc, entry.breed, x + 2, y + 12, 9, nameWidth);
  box(doc, armbandX, y + 1.5, armbandWidth, 11);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.text(formatPacketArmband(entry.armband), armbandX + armbandWidth / 2, y + 9.5, {
    align: 'center',
  });
  const registrationWidth = 34;
  text(doc, entry.handler, x + 2, y + 18, 9, WIDTH_MM - registrationWidth - 4);
  doc.setFont('helvetica', 'normal');
  doc.text(entry.registrationNumber ?? '', x + WIDTH_MM - 2, y + 18, { align: 'right' });
}

function renderClass(doc: PacketPdfDocument, page: EmergencyPacketPage, x: number, y: number) {
  box(doc, x, y, WIDTH_MM, CLASS_HEIGHT_MM);
  const { context } = page;
  const width = WIDTH_MM - 4;
  const hides = [
    context.numHides != null ? `Hides: ${context.numHides}` : '',
    context.distractionCount != null ? `Distractions: ${context.distractionCount}` : '',
  ]
    .filter(Boolean)
    .join('    ');
  doc.setFont('helvetica', 'bold');
  const classLine = context.classLabel ?? '';
  fitFontSize(doc, classLine, width, CLASS_MAX_PT, CLASS_MIN_PT);
  doc.text(fitTextToWidth(doc, classLine, width), x + 2, y + CLASS_BASELINE_MM);
  const lines = [
    [formatPacketDateText(context.trialDate), context.trialLabel, context.ringLabel]
      .filter(Boolean)
      .join('   '),
    judgeDetailLine(context.judgeName) ?? '',
  ];
  if (hides) lines.push(hides);
  const firstY = y + CLASS_BASELINE_MM + AFTER_CLASS_MM;
  lines.forEach((line, index) => {
    text(doc, line, x + 2, firstY + index * LINE_MM, 9, width);
  });
  if (!context.timeLimitLabel) return;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  const limits = doc.splitTextToSize(context.timeLimitLabel, width).slice(0, 2);
  doc.text(limits, x + 2, firstY + lines.length * LINE_MM);
}

function renderTimes(doc: PacketPdfDocument, areaCount: number, x: number, y: number) {
  const count = Math.min(MAX_TIME_ROWS, Math.max(1, areaCount));
  const labels = Array.from({ length: count }, (_, index) => `Time ${index + 1}`);
  // Areas beyond what the column holds are named rather than silently dropped.
  if (areaCount > count) labels[count - 1] = `+${areaCount - count + 1}`;
  if (areaCount <= 1) labels[0] = 'Time';
  const rowHeight = RESULTS_HEIGHT_MM / Math.max(MIN_TIME_ROW_SLOTS, count);
  labels.forEach((label, index) => {
    const lineY = y + (index + 1) * rowHeight - TIME_LABEL_MM;
    text(doc, label, x, lineY - 0.5, 7, TIME_AREA_LABEL_MM - 1);
    let segmentX = x + TIME_AREA_LABEL_MM;
    TIME_SEGMENTS.forEach((segment, segmentIndex) => {
      doc.setDrawColor(60, 60, 60);
      doc.line(segmentX, lineY, segmentX + segment.width, lineY);
      text(doc, segment.label, segmentX, lineY + 2.5, 6.5, segment.width);
      segmentX += segment.width;
      if (segmentIndex < TIME_SEGMENTS.length - 1) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(14);
        doc.text(segmentIndex === 0 ? ':' : '.', segmentX + TIME_MARK_GAP_MM / 2, lineY - 1, {
          align: 'center',
        });
        segmentX += TIME_MARK_GAP_MM;
      }
    });
  });
}

function renderResults(
  doc: PacketPdfDocument,
  config: ScoresheetRegistryConfig,
  areaCount: number,
  x: number,
  y: number
) {
  box(doc, x, y, 22, QUALIFIED_HEIGHT_MM);
  text(doc, 'Qualified', x + 2, y + 8, 11, 19, 'bold');
  box(doc, x + 23, y, LEFT_COLUMN_MM - 23, QUALIFIED_HEIGHT_MM);
  text(doc, 'Hides', x + 24, y + 5.5, 8, 9);
  text(doc, 'Found', x + 24, y + 9.5, 8, 9);
  box(doc, x + 33, y + 1.5, 7.5, QUALIFIED_HEIGHT_MM - 3);

  const faultsY = y + QUALIFIED_HEIGHT_MM + BLOCK_GAP_MM;
  const faultsHeight = RESULTS_HEIGHT_MM - QUALIFIED_HEIGHT_MM - BLOCK_GAP_MM;
  box(doc, x, faultsY, LEFT_COLUMN_MM, faultsHeight);
  config.faultCounters.forEach((label, index) => {
    const rowY = faultsY + 8 + index * 8.5;
    text(doc, `${label}:`, x + 2, rowY, 9, 28);
    doc.line(x + 31, rowY + 0.5, x + LEFT_COLUMN_MM - 2, rowY + 0.5);
  });

  renderTimes(doc, areaCount, x + LEFT_COLUMN_MM + COLUMN_GAP_MM, y);
}

function renderReasons(
  doc: PacketPdfDocument,
  config: ScoresheetRegistryConfig,
  x: number,
  y: number
) {
  const columnWidth = (WIDTH_MM - COLUMN_GAP_MM) / 2;
  const columns = [
    config.nqReasons.map(reason => `NQ - ${reason}`),
    [...config.exReasons.map(reason => `EX - ${reason}`), 'AB - Absent'],
  ];
  columns.forEach((reasons, column) => {
    const columnX = x + column * (columnWidth + COLUMN_GAP_MM);
    box(doc, columnX, y, columnWidth, REASONS_HEIGHT_MM);
    reasons.forEach((reason, index) => {
      text(doc, reason, columnX + 1.5, y + 4 + index * LINE_MM, 8, columnWidth - 3);
    });
  });
}

function renderQuarter(
  doc: PacketPdfDocument,
  page: EmergencyPacketPage,
  entry: EmergencyPacketEntry,
  x: number,
  top: number
) {
  const config = resolveScoresheetConfig(page.context.registryId);
  doc.setTextColor(20, 20, 20);
  doc.setLineWidth(0.25);
  let y = top;
  text(doc, 'myK9Show', x + 1, y + 3.5, 9, BRAND_WIDTH_MM - 2, 'bold');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(`${config.orgTitle} Scoresheet`, x + WIDTH_MM - 1, y + 3.5, { align: 'right' });
  y += TITLE_HEIGHT_MM + BLOCK_GAP_MM;
  renderDog(doc, entry, x, y);
  y += DOG_HEIGHT_MM + BLOCK_GAP_MM;
  renderClass(doc, page, x, y);
  y += CLASS_HEIGHT_MM + BLOCK_GAP_MM;
  renderResults(doc, config, page.context.areaCount ?? 1, x, y);
  y += RESULTS_HEIGHT_MM + BLOCK_GAP_MM;
  renderReasons(doc, config, x, y);
}

/** Fills the page left to right, then top to bottom. */
export function renderQuarterScoreSheets(doc: PacketPdfDocument, page: EmergencyPacketPage): void {
  page.entries.slice(0, QUARTER_SHEETS_PER_PAGE).forEach((entry, index) => {
    const x = (index % 2) * QUARTER_WIDTH_MM + MARGIN_MM;
    const y = Math.floor(index / 2) * QUARTER_HEIGHT_MM + MARGIN_MM;
    renderQuarter(doc, page, entry, x, y);
  });
}
