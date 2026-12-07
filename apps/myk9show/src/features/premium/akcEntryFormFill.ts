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

function shortDateLine(trial: PremiumTrial): string {
  const date = parseTrialDate(trial.date);
  if (!date) return trial.date;
  const shortDate = `${date.getUTCMonth() + 1}/${date.getUTCDate()}/${String(date.getUTCFullYear()).slice(-2)}`;
  return `${WEEKDAYS[date.getUTCDay()].replace(',', '')} ${shortDate}`;
}

/** Wraps `text` into lines no wider than `width`, breaking inside a word only when it alone is too wide. */
export function wrapLabelText(
  text: string,
  font: Pick<PDFFont, 'widthOfTextAtSize'>,
  size: number,
  width: number
): string[] {
  const lines: string[] = [];
  let line = '';
  const push = (word: string) => {
    const candidate = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= width) {
      line = candidate;
      return;
    }
    if (line) lines.push(line);
    line = '';
    if (font.widthOfTextAtSize(word, size) <= width) {
      line = word;
      return;
    }
    for (const char of word) {
      if (line && font.widthOfTextAtSize(line + char, size) > width) {
        lines.push(line);
        line = '';
      }
      line += char;
    }
  };
  text.split(/\s+/).filter(Boolean).forEach(push);
  if (line) lines.push(line);
  return lines;
}

/** Stored trial types vary in spelling: `scent_work` (most rows), "Scent Work", "Scent Work Nationals". */
const SCENT_WORK = /scent[\s_-]*work/i;

/**
 * The trials the Scent Work form carries, in date order. A mixed-sport AKC show's other trials
 * get no row: the form's classes are Scent Work's.
 */
export function akcEntryFormTrials(premium: GeneratedPremium): PremiumTrial[] {
  return premium.trials
    .filter(trial => SCENT_WORK.test(trial.type))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** One copy of the form carries six trials; more trials take another copy each. */
export function chunkTrialsForForm(trials: PremiumTrial[]): PremiumTrial[][] {
  const chunks: PremiumTrial[][] = [];
  for (let i = 0; i < trials.length; i += AKC_ENTRY_FORM_ROW_COUNT) {
    chunks.push(trials.slice(i, i + AKC_ENTRY_FORM_ROW_COUNT));
  }
  return chunks;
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

const LABEL_SIZES = [6.5, 6, 5.5, 5, 4.5, 4];
const LABEL_BOTTOM_MARGIN = 3;

/**
 * Lays the trial's full name (wrapped, so two trials on one day stay apart) and its date into the
 * row's label cell: the largest type at which every line fits the cell's width and height. At the
 * smallest type a name still too long is cut at the last line that fits, with "..."; the premium's
 * schedule carries the full name.
 */
export function layoutRowLabel(
  name: string,
  dateLine: string,
  font: Pick<PDFFont, 'widthOfTextAtSize'>
): { size: number; lines: string[] } {
  const width = LABEL_WIDTH - 6;
  const text = name.trim() || 'Trial';
  for (const size of LABEL_SIZES) {
    const lines = [...wrapLabelText(text, font, size, width), dateLine];
    const fits =
      lines.length * (size + 1) <= ROW_HEIGHT - LABEL_BOTTOM_MARGIN &&
      font.widthOfTextAtSize(dateLine, size) <= width;
    if (fits) return { size, lines };
  }
  const size = LABEL_SIZES[LABEL_SIZES.length - 1];
  const room = Math.floor((ROW_HEIGHT - LABEL_BOTTOM_MARGIN) / (size + 1)) - 1;
  const nameLines = wrapLabelText(text, font, size, width).slice(0, room);
  let last = nameLines[room - 1] ?? '';
  if (nameLines.length === room && wrapLabelText(text, font, size, width).length > room) {
    while (last.length > 1 && font.widthOfTextAtSize(`${last}...`, size) > width) {
      last = last.slice(0, -1);
    }
    nameLines[room - 1] = `${last}...`;
  }
  // A date wider than the cell at the smallest type loses its year rather than overrun the grid.
  const dateFits = font.widthOfTextAtSize(dateLine, size) <= width;
  return { size, lines: [...nameLines, dateFits ? dateLine : dateLine.replace(/\/\d+$/, '')] };
}

function drawRowLabel(page: PDFPage, font: PDFFont, trial: PremiumTrial, rowTop: number) {
  const { size, lines } = layoutRowLabel(trial.name, shortDateLine(trial), font);
  lines.forEach((line, i) => {
    page.drawText(line, {
      x: LABEL_LEFT + 2,
      y: PAGE_HEIGHT - rowTop - 8 - i * (size + 1),
      size,
      font,
      color: grayscale(0),
    });
  });
}

function entryFeeLine(premium: GeneratedPremium, trials: PremiumTrial[]): string | null {
  const pre = premium.show.preEntryFee ?? 0;
  const dayOf = printableDayOfFee(premium.show.dayOfFee);
  if (pre <= 0 && dayOf === null) return null;
  const parts = [pre > 0 ? `$${pre} pre-entry` : null, dayOf !== null ? `$${dayOf} day-of` : null];
  const varies = trials.some(t => t.classes.some(c => (c.entryFee ?? 0) > 0));
  const base = `Entry fee per class: ${parts.filter(Boolean).join(' · ')}`;
  return varies ? `${base} (some classes differ, see the premium list)` : base;
}

/**
 * Fills the blank template (already loaded as `formDoc`) for this show; see the file comment.
 * Run before the premium's pages are inserted, so page 0 is the form.
 */
export async function fillAkcEntryFormForShow(
  formDoc: PDFDocument,
  premium: GeneratedPremium,
  trials: PremiumTrial[]
): Promise<void> {
  const page = formDoc.getPage(0);
  const font = await formDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await formDoc.embedFont(StandardFonts.HelveticaBold);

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

    drawRowLabel(page, font, trial, rowTop);
  });

  const { left, top, width, height } = INSTRUCTION_BOX;
  whiteOut(page, left, top, width, height);
  const fee = entryFeeLine(premium, trials);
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
