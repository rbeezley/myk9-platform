/**
 * The quarter-sheet score sheet (MYK9-3648): four dogs on a portrait letter page, one to a
 * quarter, so the sheets can be cut apart. Layout follows `docs/mySWT/scoresheet_quarter.png`.
 */
import { formatPacketArmband } from './armband.ts';
import type { PacketPdfDocument } from './buildEmergencyTrialPacketPdf.ts';
import { formatPacketDateText } from './packetDateText.ts';
import { fitTextToWidth } from './pdfText.ts';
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

const TITLE_HEIGHT_MM = 7;
/** The app's name, where the reference prints its logo. */
const BRAND_WIDTH_MM = 25;
const DOG_HEIGHT_MM = 21;
const CLASS_HEIGHT_MM = 25;
const RESULTS_HEIGHT_MM = 43;
const REASONS_HEIGHT_MM = 26;
const QUALIFIED_HEIGHT_MM = 13;
const BLOCK_GAP_MM = 1.2;
const LINE_MM = 3.9;

/**
 * A box for each area the class searches, plus Total. A one-area class has one time to write, so
 * it gets one box (owner, 2026-12-27).
 */
const MAX_TIME_BOXES = 5;
const TIME_GAP_MM = 1;
/** Where the printed `:` and `.` sit, from the box's left edge, after its label. */
const COLON_OFFSET_MM = 22;
const POINT_OFFSET_MM = 36;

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
  const lines: Array<[string, 'normal' | 'bold']> = [
    [
      [formatPacketDateText(context.trialDate), context.trialLabel].filter(Boolean).join('   '),
      'normal',
    ],
    [[context.ringLabel, context.classLabel].filter(Boolean).join('   '), 'bold'],
    [judgeDetailLine(context.judgeName) ?? '', 'normal'],
  ];
  if (hides) lines.push([hides, 'normal']);
  lines.forEach(([line, style], index) => {
    text(doc, line, x + 2, y + 4.5 + index * LINE_MM, 9, width, style);
  });
  if (!context.timeLimitLabel) return;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  const limits = doc.splitTextToSize(context.timeLimitLabel, width).slice(0, 2);
  doc.text(limits, x + 2, y + 4.5 + lines.length * LINE_MM);
}

function renderTimes(doc: PacketPdfDocument, areaCount: number, x: number, y: number) {
  const width = WIDTH_MM - LEFT_COLUMN_MM - COLUMN_GAP_MM;
  const oneArea = areaCount <= 1;
  const count = Math.min(MAX_TIME_BOXES, areaCount);
  const labels = Array.from({ length: count }, (_, index) => `Time ${index + 1}`);
  // Areas beyond what the column holds are named rather than silently dropped.
  if (areaCount > count) labels[count - 1] = `+${areaCount - count + 1}`;
  labels.push('Total');
  if (oneArea) labels.splice(0, labels.length, 'Time');
  // Three areas and a Total fill the column; fewer boxes keep that size rather than stretching.
  const rows = Math.max(4, labels.length);
  const height = oneArea
    ? QUALIFIED_HEIGHT_MM
    : (RESULTS_HEIGHT_MM - TIME_GAP_MM * (rows - 1)) / rows;
  labels.forEach((label, index) => {
    const top = y + index * (height + TIME_GAP_MM);
    box(doc, x, top, width, height);
    text(doc, label, x + 1, top + 3, 7, 12);
    doc.setFontSize(14);
    doc.text(':', x + COLON_OFFSET_MM, top + height - 2.5, { align: 'center' });
    doc.text('.', x + POINT_OFFSET_MM, top + height - 2.5, { align: 'center' });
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
  text(doc, 'myK9Show', x + 1, y + 5, 12, BRAND_WIDTH_MM - 2, 'bold');
  const titleX = x + BRAND_WIDTH_MM;
  const titleWidth = WIDTH_MM - BRAND_WIDTH_MM;
  box(doc, titleX, y, titleWidth, TITLE_HEIGHT_MM);
  doc.setFontSize(11);
  doc.text(`${config.orgTitle} Scoresheet`, titleX + titleWidth / 2, y + 5, { align: 'center' });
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
