/**
 * Draws values onto an official form that has no AcroForm fields (MYK9-3683, MYK9-3829). Every
 * page of the output is a fresh copy of the registry's one-page template.
 */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';

import { toWinAnsiSafeText } from './winAnsiText';

/** A cell's left and right edges, in PDF points from the left of the page. */
export type Span = readonly [left: number, right: number];

/** One value to draw: its cell and baseline (measured from the TOP of the page). */
export interface Mark {
  text: string;
  span: Span;
  baseline: number;
  /** A second line for text too long for the first at full size (MYK9-3849). */
  overflow?: { span: Span; baseline: number };
}

const FULL_SIZE = 9;
const SMALLEST_SIZE = 5;

const widthOf = ([left, right]: Span) => right - left - 4;

/** The longest start of `text` that fits `width`; `atWords` ends it at a space when there is one. */
function fittingStart(
  text: string,
  font: PDFFont,
  size: number,
  width: number,
  atWords = false
): string {
  let end = text.length;
  while (end > 1 && font.widthOfTextAtSize(text.slice(0, end), size) > width) end -= 1;
  const space = atWords && end < text.length ? text.lastIndexOf(' ', end) : -1;
  return text.slice(0, space > 0 ? space : end);
}

async function drawMark(page: PDFPage, font: PDFFont, mark: Mark): Promise<void> {
  const text = (await toWinAnsiSafeText(mark.text)).trim();
  if (!text) return;

  const { span, baseline, overflow } = mark;
  const fits = (size: number) => {
    if (!overflow) return font.widthOfTextAtSize(text, size) <= widthOf(span);
    const rest = text.slice(fittingStart(text, font, size, widthOf(span), true).length).trim();
    return font.widthOfTextAtSize(rest, size) <= widthOf(overflow.span);
  };

  let size = FULL_SIZE;
  while (size > SMALLEST_SIZE && !fits(size)) size -= 0.5;

  const first = fittingStart(text, font, size, widthOf(span), Boolean(overflow));
  drawLine(page, font, size, first, span, baseline);
  if (!overflow) return;
  const rest = text.slice(first.length).trim();
  if (!rest) return;
  drawLine(
    page,
    font,
    size,
    fittingStart(rest, font, size, widthOf(overflow.span)),
    overflow.span,
    overflow.baseline
  );
}

function drawLine(
  page: PDFPage,
  font: PDFFont,
  size: number,
  text: string,
  [left, right]: Span,
  baseline: number
): void {
  // Ticks sit in the middle of their box; everything else starts at the cell's left edge.
  const x =
    text === 'X' ? left + (right - left - font.widthOfTextAtSize(text, size)) / 2 : left + 2;
  page.drawText(text, { x, y: page.getHeight() - baseline, size, font, color: rgb(0, 0, 0) });
}

/** A page of the form (marks on the template), or a plain continuation page of the same size. */
export type FormPage = Mark[] | { plain: Mark[] };

export async function drawFormPages(
  templateBytes: Uint8Array,
  pages: FormPage[]
): Promise<Uint8Array> {
  const source = await PDFDocument.load(templateBytes);
  const output = await PDFDocument.create();
  const font = await output.embedFont(StandardFonts.Helvetica);

  for (const formPage of pages) {
    const [copy] = await output.copyPages(source, [0]);
    if (!copy) throw new Error('Unable to load the form template page.');
    const plain = !Array.isArray(formPage);
    const page = output.addPage(plain ? [copy.getWidth(), copy.getHeight()] : copy);
    const pageMarks = plain ? formPage.plain : formPage;
    for (const mark of pageMarks) await drawMark(page, font, mark);
  }

  return output.save();
}
