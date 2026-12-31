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
}

async function drawMark(page: PDFPage, font: PDFFont, mark: Mark): Promise<void> {
  let text = (await toWinAnsiSafeText(mark.text)).trim();
  if (!text) return;

  const [left, right] = mark.span;
  const width = right - left - 4;
  let size = 9;
  while (size > 5 && font.widthOfTextAtSize(text, size) > width) size -= 0.5;
  while (text.length > 1 && font.widthOfTextAtSize(text, size) > width) text = text.slice(0, -1);

  // Ticks sit in the middle of their box; everything else starts at the cell's left edge.
  const x =
    text === 'X' ? left + (right - left - font.widthOfTextAtSize(text, size)) / 2 : left + 2;
  page.drawText(text, { x, y: page.getHeight() - mark.baseline, size, font, color: rgb(0, 0, 0) });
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
