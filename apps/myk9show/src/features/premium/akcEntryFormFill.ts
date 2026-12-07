import { PDFDocument, StandardFonts, grayscale, type PDFFont, type PDFPage } from 'pdf-lib';
import type { GeneratedPremium } from '@/types/premium-types';
import { printableDayOfFee } from '@/features/_shared/dayOfFee';
import {
  ENTRY_GRID_ROWS,
  type EntryGridElement,
  type EntryGridLevel,
} from '@/features/organization-forms/akcScentWorkEntryForm';

/**
 * MYK9-1952: the blank AKC entry form carries "Fri., x/x/17" dates and a yellow "CLUBS: Remove any
 * days/classes not being offered" instruction, which the AKC leaves for the club to edit. The
 * premium's copy is that edit, made from the show's trials: each trial takes a row (its own day
 * and date), unused rows are blanked and their checkboxes dropped from the form, and the
 * instruction becomes the show's entry fee. Classes inside a used row stay: erasing single
 * checkboxes from the flat page cannot be done cleanly, and the entry form is the exhibitor's pick.
 */

/** The template's six trial rows, top to bottom. */
export const AKC_ENTRY_FORM_ROW_COUNT = ENTRY_GRID_ROWS.length;

// Page geometry, in PDF points from the top-left (the page is 792 x 612, landscape).
const PAGE_HEIGHT = 612;
const FIRST_ROW_TOP = 87.6;
const ROW_PITCH = 34.69;
const ROW_HEIGHT = 33;
const LABEL_LEFT = 24;
const LABEL_WIDTH = 40;
const GRID_LEFT = 67;
const GRID_RIGHT = 372;
const INSTRUCTION_BOX = { left: 95, top: 306, width: 215, height: 23 };

const ELEMENTS: EntryGridElement[] = [
  'Container',
  'Interior',
  'Exterior',
  'Buried',
  'Handler Discrimination',
];
const LEVELS: EntryGridLevel[] = ['Novice', 'Advanced', 'Excellent', 'Master'];
const WEEKDAYS = ['Sun.,', 'Mon.,', 'Tue.,', 'Wed.,', 'Thu.,', 'Fri.,', 'Sat.,'];

type PremiumTrial = GeneratedPremium['trials'][number];

function whiteOut(page: PDFPage, left: number, top: number, width: number, height: number) {
  page.drawRectangle({
    x: left,
    y: PAGE_HEIGHT - top - height,
    width,
    height,
    color: grayscale(1),
  });
}

function parseTrialDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return null;
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
}

function rowLabelLines(trial: PremiumTrial, trialNumberOnDay: number): string[] {
  const date = parseTrialDate(trial.date);
  if (!date) return [`Trial ${trialNumberOnDay}`, trial.date];
  const shortDate = `${date.getUTCMonth() + 1}/${date.getUTCDate()}/${String(date.getUTCFullYear()).slice(-2)}`;
  return [`Trial ${trialNumberOnDay}`, WEEKDAYS[date.getUTCDay()], shortDate];
}

/** Whether the template's six rows can carry every trial of this premium. */
export function akcEntryFormFitsTrials(premium: GeneratedPremium): boolean {
  return premium.trials.length >= 1 && premium.trials.length <= AKC_ENTRY_FORM_ROW_COUNT;
}

/** Blanks a checkbox and drops its field from the form. */
function dropCheckbox(doc: PDFDocument, page: PDFPage, name: string) {
  const form = doc.getForm();
  const field = form.getFieldMaybe(name);
  if (!field) return;
  for (const widget of field.acroField.getWidgets()) {
    const rect = widget.getRectangle();
    page.drawRectangle({
      x: rect.x - 3,
      y: rect.y - 0.5,
      width: rect.width + 6,
      height: rect.height + 1,
      color: grayscale(1),
    });
  }
  form.removeField(field);
}

function drawRowLabel(page: PDFPage, font: PDFFont, lines: string[], rowTop: number) {
  lines.forEach((line, i) => {
    page.drawText(line, {
      x: LABEL_LEFT + 2,
      y: PAGE_HEIGHT - rowTop - 9 - i * 11,
      size: 8,
      font,
      color: grayscale(0),
    });
  });
}

function entryFeeLine(premium: GeneratedPremium): string | null {
  const pre = premium.show.preEntryFee ?? 0;
  const dayOf = printableDayOfFee(premium.show.dayOfFee);
  if (pre <= 0 && dayOf === null) return null;
  const parts = [pre > 0 ? `$${pre} pre-entry` : null, dayOf !== null ? `$${dayOf} day-of` : null];
  const varies = premium.trials.some(t => t.classes.some(c => (c.entryFee ?? 0) > 0));
  const base = `Entry fee per class: ${parts.filter(Boolean).join(' · ')}`;
  return varies ? `${base} (some classes differ, see the premium list)` : base;
}

/**
 * Fills the blank template (already loaded as `formDoc`) for this show; see the file comment.
 * Run before the premium's pages are inserted, so page 0 is the form.
 */
export async function fillAkcEntryFormForShow(
  formDoc: PDFDocument,
  premium: GeneratedPremium
): Promise<void> {
  const page = formDoc.getPage(0);
  const font = await formDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await formDoc.embedFont(StandardFonts.HelveticaBold);

  const trials = [...premium.trials].sort((a, b) => a.date.localeCompare(b.date));
  const seenPerDay = new Map<string, number>();

  ENTRY_GRID_ROWS.forEach((row, rowIndex) => {
    const rowTop = FIRST_ROW_TOP + rowIndex * ROW_PITCH - 1;
    const trial = trials[rowIndex];

    whiteOut(page, LABEL_LEFT, rowTop, LABEL_WIDTH, ROW_HEIGHT);

    if (!trial) {
      whiteOut(page, GRID_LEFT, rowTop, GRID_RIGHT - GRID_LEFT, ROW_HEIGHT);
      dropCheckbox(formDoc, page, row.Detective);
      for (const element of ELEMENTS) {
        for (const level of LEVELS) dropCheckbox(formDoc, page, row[element][level]);
      }
      return;
    }

    const day = trial.date.slice(0, 10);
    const numberOnDay = (seenPerDay.get(day) ?? 0) + 1;
    seenPerDay.set(day, numberOnDay);
    drawRowLabel(page, font, rowLabelLines(trial, numberOnDay), rowTop);
  });

  const { left, top, width, height } = INSTRUCTION_BOX;
  whiteOut(page, left, top, width, height);
  const fee = entryFeeLine(premium);
  if (fee) {
    page.drawText(fee, {
      x: left + 4,
      y: PAGE_HEIGHT - top - 14,
      size: 8,
      font: boldFont,
      color: grayscale(0),
      maxWidth: width,
    });
  }
}
