/**
 * The times a judge writes on a full-width scoresheet block (MYK9-3647, MYK9-3821): minutes,
 * seconds and hundredths each on an underline, under the armband and dog. A class with several
 * areas gets one group per area and no total; the app adds them.
 */
import type { PacketPdfDocument } from './buildEmergencyTrialPacketPdf.ts';

const LEFT_MM = 16;
const ROW_WIDTH_MM = 116;
/** From the dog block's top. The writing space is above the line, the small labels below it. */
export const TIME_WRITE_HEIGHT_MM = 11;
export const TIME_LINE_Y_MM = 35.8;
const TIME_LABEL_BASELINE_MM = 38.5;
/** Minutes are almost always one digit (two in a pinch); seconds and hundredths always two. */
const SEGMENT_WIDTHS_MM = [10, 14, 14] as const;
const WHOLE_TIME_WIDTH_MM = 38;
/** Room for the `:` and `.`, in a one-area row and inside one area's group. */
const ONE_AREA_MARK_GAP_MM = 4;
const AREA_MARK_GAP_MM = 2.5;
const AREA_GAP_MM = 6;
/** The most area groups the row holds before each gets too narrow to write in. */
const MAX_GROUPS = 4;
const LABEL_PT = 8;
const AREA_LABEL_PT = 6.5;
const MARK_PT = 16;
const SEGMENT_LABELS = ['MM', 'SS', 'TT'] as const;

function areaLabels(areaCount: number): string[] {
  const labels = Array.from({ length: areaCount }, (_, index) => `A${index + 1}`);
  // Areas beyond what the row holds are named rather than silently dropped.
  if (labels.length <= MAX_GROUPS) return labels;
  return [...labels.slice(0, MAX_GROUPS - 1), `+${areaCount - (MAX_GROUPS - 1)}`];
}

export function renderTimeRow(doc: PacketPdfDocument, areaCount: number, y0: number): void {
  const oneArea = areaCount <= 1;
  const groups = oneArea ? [''] : areaLabels(areaCount);
  const groupWidth = Math.min(
    WHOLE_TIME_WIDTH_MM,
    (ROW_WIDTH_MM - AREA_GAP_MM * (groups.length - 1)) / groups.length
  );
  const markGap = oneArea ? ONE_AREA_MARK_GAP_MM : AREA_MARK_GAP_MM;
  // One area keeps the full digit widths; a group shares its width between them.
  const scale = oneArea ? 1 : (groupWidth - 2 * markGap) / WHOLE_TIME_WIDTH_MM;
  const lineY = y0 + TIME_LINE_Y_MM;
  doc.setFont('helvetica', 'normal');
  doc.setDrawColor(60, 60, 60);
  groups.forEach((area, groupIndex) => {
    let x = LEFT_MM + groupIndex * (groupWidth + AREA_GAP_MM);
    SEGMENT_WIDTHS_MM.forEach((segmentWidth, index) => {
      const width = segmentWidth * scale;
      doc.setFontSize(oneArea ? LABEL_PT : AREA_LABEL_PT);
      if (area && index === 0) doc.text(area, x, y0 + TIME_LABEL_BASELINE_MM);
      // The area name shares the label row, so its MM sits at the right of the first line.
      const label = SEGMENT_LABELS[index] ?? '';
      const labelX = area && index === 0 ? x + width - doc.getTextWidth(label) : x;
      doc.text(label, labelX, y0 + TIME_LABEL_BASELINE_MM);
      doc.line(x, lineY, x + width, lineY);
      if (index < SEGMENT_WIDTHS_MM.length - 1) {
        doc.setFontSize(MARK_PT);
        doc.text(index === 0 ? ':' : '.', x + width + markGap / 2, lineY - 1.5, {
          align: 'center',
        });
      }
      x += width + markGap;
    });
  });
}
