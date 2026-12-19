import { PDFDocument, StandardFonts, grayscale, type PDFFont, type PDFPage } from 'pdf-lib';
import type { GeneratedPremium } from '@/types/premium-types';
import { premiumPrintableDayOfFee } from './premiumEntryTerms';
import {
  ENTRY_GRID_ROWS,
  type EntryGridElement,
  type EntryGridLevel,
} from '@/features/organization-forms/akcScentWorkEntryForm';
import { toWinAnsiSafeText } from '@/features/organization-forms/winAnsiText';
import { removeTextInRegions, type TextRegion } from './akcEntryFormTemplateText';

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
// The yellow instruction's band under the grid, down to the form's first box: the entry fee line
// and the trial key take its place.
const KEY_BOX = { left: 26, top: 306, width: 344, height: 34 };
const KEY_SIZES = [6.5, 6, 5.5, 5, 4.5];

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

function shortDate(date: Date): string {
  return `${date.getUTCMonth() + 1}/${date.getUTCDate()}/${String(date.getUTCFullYear()).slice(-2)}`;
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

/**
 * The trial editor takes any name, but pdf-lib's Helvetica throws on a character WinAnsi cannot
 * encode ("Łódź Trial"), which would fail the whole premium PDF. Names and dates are made safe once,
 * before any width measuring or drawing (the same policy as the other entry forms, MYK9-846).
 */
async function withWinAnsiSafeTrials(trials: PremiumTrial[]): Promise<PremiumTrial[]> {
  return Promise.all(
    trials.map(async trial => ({
      ...trial,
      name: await toWinAnsiSafeText(trial.name),
      date: await toWinAnsiSafeText(trial.date),
    }))
  );
}

/** "Trial 3", then the day and date, in the row's label cell. */
function drawRowLabel(
  page: PDFPage,
  font: PDFFont,
  trial: PremiumTrial,
  number: number,
  rowTop: number
) {
  const date = parseTrialDate(trial.date);
  const lines = date
    ? [`Trial ${number}`, WEEKDAYS[date.getUTCDay()], shortDate(date)]
    : [`Trial ${number}`, trial.date];
  lines.forEach((line, i) => {
    page.drawText(line, {
      x: LABEL_LEFT + 2,
      y: PAGE_HEIGHT - rowTop - 9 - i * 10,
      size: 8,
      font,
      color: grayscale(0),
    });
  });
}

/**
 * The key to the row numbers: "1 Saturday AM · 2 Saturday PM", every name in full, in the largest
 * type at which it fits the band under the grid.
 */
export function layoutTrialKey(
  entries: string[],
  font: Pick<PDFFont, 'widthOfTextAtSize'>,
  room: number
): { size: number; lines: string[]; fits: boolean } {
  const text = entries.join('  ·  ');
  let size = KEY_SIZES[0];
  let lines: string[] = [];
  for (const candidate of KEY_SIZES) {
    size = candidate;
    lines = wrapLabelText(text, font, size, KEY_BOX.width - 4);
    if (lines.length * (size + 1) <= room) return { size, lines, fits: true };
  }
  // Still too long at the smallest type: the caller moves the key to its own page.
  return { size, lines, fits: false };
}

export function entryFeeLine(premium: GeneratedPremium, trials: PremiumTrial[]): string | null {
  const pre = premium.show.preEntryFee ?? 0;
  const dayOf = premiumPrintableDayOfFee(premium.show);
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
  unsafeTrials: PremiumTrial[],
  firstTrialNumber = 1
): Promise<{ keyOverflowed: boolean }> {
  const trials = await withWinAnsiSafeTrials(unsafeTrials);
  const page = formDoc.getPage(0);
  const font = await formDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await formDoc.embedFont(StandardFonts.HelveticaBold);

  // The white boxes below only hide the template's text (MYK9-3154); take it out of the page too.
  removeTextInRegions(formDoc, page, PAGE_HEIGHT, [
    ...ENTRY_GRID_ROWS.flatMap((_, rowIndex): TextRegion[] => {
      const top = FIRST_ROW_TOP + rowIndex * ROW_PITCH - 1;
      const label = { left: LABEL_LEFT, top, width: LABEL_WIDTH, height: ROW_HEIGHT };
      // A row with no trial is blanked whole (below), class grid included.
      return rowIndex < trials.length
        ? [label]
        : [label, { left: GRID_LEFT, top, width: GRID_RIGHT - GRID_LEFT, height: ROW_HEIGHT }];
    }),
    { left: 10, top: KEY_BOX.top - 1, width: 370, height: KEY_BOX.height + 1 },
  ]);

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

    drawRowLabel(page, font, trial, firstTrialNumber + rowIndex, rowTop);
  });

  const { left, top, width, height } = KEY_BOX;
  // Wider than the text: the template's yellow highlight and its end marks run past the key.
  whiteOut(page, 10, top - 1, 370, height + 1);
  let y = top;
  const rawFee = entryFeeLine(premium, trials);
  const fee = rawFee ? await toWinAnsiSafeText(rawFee) : rawFee;
  if (fee) {
    page.drawText(fee, {
      x: left,
      y: PAGE_HEIGHT - y - 9,
      size: 8,
      font: boldFont,
      color: grayscale(0),
      maxWidth: width,
    });
    y += 11;
  }
  const key = layoutTrialKey(trialKeyEntries(trials, firstTrialNumber), font, top + height - y);
  // A key that cannot fit the band is never squeezed into the boxes below it: the band points to
  // the key pages the caller appends after the forms.
  const lines = key.fits
    ? key.lines
    : ['Trial names: see the trial key following the entry forms.'];
  const size = key.fits ? key.size : KEY_SIZES[1];
  lines.forEach((line, i) => {
    page.drawText(line, {
      x: left,
      y: PAGE_HEIGHT - y - (size + 0.5) - i * (size + 1),
      size,
      font,
      color: grayscale(0),
    });
  });
  return { keyOverflowed: !key.fits };
}

/** "1 Saturday AM", the key's entry for a row. */
export function trialKeyEntries(trials: PremiumTrial[], firstTrialNumber = 1): string[] {
  return trials.map((trial, i) => `${firstTrialNumber + i} ${trial.name.trim() || 'Trial'}`);
}

/**
 * The key on a page of its own, for a show whose trial names do not fit the form's band: every
 * trial, numbered as on the form, in full, over as many pages as the names need.
 */
export async function addTrialKeyPages(
  doc: PDFDocument,
  unsafeTrials: PremiumTrial[]
): Promise<void> {
  const trials = await withWinAnsiSafeTrials(unsafeTrials);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const boldFont = await doc.embedFont(StandardFonts.HelveticaBold);
  const [width, height] = [792, 612];
  const margin = 48;
  const size = 11;
  const lineHeight = size + 4;
  let page = doc.addPage([width, height]);
  const heading = (target: PDFPage) =>
    target.drawText('AKC entry form: trial key', {
      x: margin,
      y: height - margin,
      size: 14,
      font: boldFont,
      color: grayscale(0),
    });
  heading(page);
  let y = height - margin - 28;
  for (const entry of trialKeyEntries(trials)) {
    for (const line of wrapLabelText(entry, font, size, width - 2 * margin)) {
      if (y < margin) {
        page = doc.addPage([width, height]);
        heading(page);
        y = height - margin - 28;
      }
      page.drawText(line, { x: margin, y, size, font, color: grayscale(0) });
      y -= lineHeight;
    }
  }
}
