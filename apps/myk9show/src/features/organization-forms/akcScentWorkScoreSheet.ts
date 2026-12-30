import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { formatClassLabel } from '@/lib/utils';
import { formatReportDate, formatTimeLimit } from '@/lib/reports/reportUtils';
import type { ReportProps } from '@/lib/reports/types';
import { trialEventNumber } from './reportValueHelpers';
import { toWinAnsiSafeText } from './winAnsiText';

const NO_RUNNERS_TEXT = 'No dogs in this selection are running, so there is no score sheet.';

export interface ScoreSheetValues {
  armNumber: string;
  breed: string;
  callName: string;
  className: string;
  date: string;
  eventNumber: string;
  timeLimits: string;
}

interface DrawSlot {
  armNumber: { x: number; y: number; maxWidth: number };
  breed: { x: number; y: number; maxWidth: number };
  callName: { x: number; y: number; maxWidth: number };
  className: { x: number; y: number; maxWidth: number };
  date: { x: number; y: number; maxWidth: number };
  eventNumber: { x: number; y: number; maxWidth: number };
  timeLimits: { x: number; y: number; maxWidth: number };
}

// Each value sits just above its blank on the template (MYK9-3776). The two halves are not an
// exact shift of each other: "Arm#:" sits further left on the right half.
const LEFT_SLOT: DrawSlot = {
  date: { x: 70, y: 559, maxWidth: 79 },
  eventNumber: { x: 224, y: 559, maxWidth: 114 },
  className: { x: 69, y: 537, maxWidth: 115 },
  armNumber: { x: 298, y: 537, maxWidth: 53 },
  callName: { x: 91, y: 515, maxWidth: 119 },
  breed: { x: 259, y: 515, maxWidth: 100 },
  timeLimits: { x: 158, y: 467, maxWidth: 144 },
};

const RIGHT_SLOT: DrawSlot = {
  ...shiftSlot(LEFT_SLOT, 387),
  armNumber: { x: 618, y: 537, maxWidth: 53 },
};

/** The values every half sheet of one class shares. */
export function buildAKCScentWorkScoreSheetHeader(
  props: ReportProps
): Pick<ScoreSheetValues, 'className' | 'date' | 'eventNumber' | 'timeLimits'> {
  return {
    className: scoreSheetClassName(props),
    date: props.trial?.date ? formatReportDate(props.trial.date) : '',
    eventNumber: trialEventNumber(props) ?? '',
    timeLimits: scoreSheetTimeLimits(props),
  };
}

/**
 * Two dogs to a page, in the order given; a page never holds two classes (MYK9-3818). With no dog
 * at all the one page says why, as the full-width score sheet does.
 */
export async function buildAKCScentWorkScoreSheetPdfBytes(input: {
  classes: ReadonlyArray<ReadonlyArray<ScoreSheetValues>>;
  templateBytes: Uint8Array;
}): Promise<Uint8Array> {
  const outputPdf = await PDFDocument.create();
  const font = await outputPdf.embedFont(StandardFonts.Helvetica);

  const sheets = input.classes.flatMap(values =>
    Array.from({ length: Math.ceil(values.length / 2) }, (_, page) =>
      values.slice(page * 2, page * 2 + 2)
    )
  );
  // One embedded copy of the form, drawn on every page: a copied page per sheet would carry its
  // own pictures, and one `copyPages` call asked for the same page twice returns one shared page.
  const [form] = sheets.length > 0 ? await outputPdf.embedPdf(input.templateBytes, [0]) : [];

  for (const [left, right] of sheets) {
    if (!form) throw new Error('Unable to load AKC Scent Work score sheet template page.');
    const page = outputPdf.addPage([form.width, form.height]);
    page.drawPage(form);
    await drawScoreSheetSlot(page, font, LEFT_SLOT, left);
    await drawScoreSheetSlot(page, font, RIGHT_SLOT, right);
  }

  if (outputPdf.getPageCount() === 0) {
    const page = outputPdf.addPage([792, 612]);
    page.drawText(NO_RUNNERS_TEXT, { x: 72, y: 540, size: 12, font });
  }

  return outputPdf.save();
}

async function drawScoreSheetSlot(
  page: PDFPage,
  font: PDFFont,
  slot: DrawSlot,
  values: ScoreSheetValues | undefined
): Promise<void> {
  if (!values) return;

  await drawFitText(page, font, values.date, slot.date);
  await drawFitText(page, font, values.eventNumber, slot.eventNumber);
  await drawFitText(page, font, values.className, slot.className);
  await drawFitText(page, font, values.armNumber, slot.armNumber);
  await drawFitText(page, font, values.callName, slot.callName);
  await drawFitText(page, font, values.breed, slot.breed);
  await drawFitText(page, font, values.timeLimits, slot.timeLimits);
}

async function drawFitText(
  page: PDFPage,
  font: PDFFont,
  value: string,
  position: { x: number; y: number; maxWidth: number }
): Promise<void> {
  const text = (await toWinAnsiSafeText(value)).trim();
  if (!text) return;

  let size = 9;
  while (size > 6 && font.widthOfTextAtSize(text, size) > position.maxWidth) {
    size -= 0.5;
  }

  page.drawText(text, {
    x: position.x,
    y: position.y,
    size,
    font,
    color: rgb(0, 0, 0),
  });
}

function scoreSheetClassName(props: ReportProps): string {
  const classData = props.classData;
  if (!classData) return '';
  return formatClassLabel(classData.element, classData.level, '', classData.section);
}

function scoreSheetTimeLimits(props: ReportProps): string {
  const classData = props.classData;
  if (!classData) return '';

  const limits =
    (classData.areaCount ?? 1) > 1
      ? [
          formatTimeLimit(classData.timeLimitSeconds),
          formatTimeLimit(classData.timeLimitArea2Seconds),
          formatTimeLimit(classData.timeLimitArea3Seconds),
        ].filter(Boolean)
      : [formatTimeLimit(classData.timeLimitSeconds)].filter(Boolean);

  return limits.join(' / ');
}

function shiftSlot(slot: DrawSlot, xOffset: number): DrawSlot {
  return Object.fromEntries(
    Object.entries(slot).map(([key, value]) => [
      key,
      {
        ...value,
        x: value.x + xOffset,
      },
    ])
  ) as unknown as DrawSlot;
}
