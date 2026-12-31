import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from 'pdf-lib';

/** A page's decoded content streams as one string; empty when the page is missing. */
async function pageContent(pdfBytes: Uint8Array, pageIndex: number): Promise<string> {
  const pdf = await PDFDocument.load(pdfBytes);
  const contentsRef = pdf.getPages()[pageIndex]?.node.get(PDFName.of('Contents'));
  const contents = contentsRef ? pdf.context.lookup(contentsRef) : undefined;
  const streams =
    contents instanceof PDFArray
      ? Array.from({ length: contents.size() }, (_, i) => pdf.context.lookup(contents.get(i)))
      : [contents];

  return streams
    .map(stream =>
      stream instanceof PDFRawStream
        ? Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1')
        : ''
    )
    .join('\n');
}

/**
 * Reads the literal strings a page's content stream actually draws with `Tj`
 * (both `(...)Tj` and hex `<...>Tj`, the two forms pdf-lib emits) — the
 * rendered-text half of MYK9-828's "every check reads the filled PDF, not
 * builder output": these marks have no AcroForm field, so `form.getTextField`
 * cannot see them.
 */
export async function extractDrawnPdfText(pdfBytes: Uint8Array, pageIndex = 0): Promise<string[]> {
  const raw = await pageContent(pdfBytes, pageIndex);

  const results: string[] = [];
  const literalPattern = /\(((?:\\.|[^()\\])*)\)\s*Tj/g;
  for (const match of raw.matchAll(literalPattern)) {
    results.push(match[1].replace(/\\(.)/g, '$1'));
  }

  const hexPattern = /<([0-9A-Fa-f]+)>\s*Tj/g;
  for (const match of raw.matchAll(hexPattern)) {
    const hex = match[1];
    let text = '';
    for (let i = 0; i + 1 < hex.length; i += 2) {
      text += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
    }
    results.push(text);
  }

  return results;
}

/** Where each string pdf-lib drew sits: its text matrix origin, in page points. */
export async function extractDrawnPdfPositions(
  pdfBytes: Uint8Array,
  pageIndex = 0
): Promise<Array<{ text: string; x: number; y: number }>> {
  const raw = await pageContent(pdfBytes, pageIndex);

  return [...raw.matchAll(/1 0 0 1 ([\d.]+) ([\d.]+) Tm\s*<([0-9A-Fa-f]+)>\s*Tj/g)].map(match => ({
    x: Number(match[1]),
    y: Number(match[2]),
    text: Buffer.from(match[3]!, 'hex').toString('latin1'),
  }));
}

/**
 * Counts a page's `/Widget` annotations directly, rather than trusting
 * `pdf.getForm().getFields()` — a page assembled by `copyPages` from an
 * unflattened source can carry over orphaned Widget annotations (still
 * visually rendered, but disconnected from any `/AcroForm` field) while
 * `getFields()` already reports `[]` for both that broken case and a
 * properly flattened one (MYK9-828 Codex round 3). This is what tells them
 * apart.
 */
export async function countWidgetAnnotations(pdfBytes: Uint8Array, pageIndex = 0): Promise<number> {
  const pdf = await PDFDocument.load(pdfBytes);
  const page = pdf.getPages()[pageIndex];
  if (!page) return 0;

  const annotsRef = page.node.get(PDFName.of('Annots'));
  const annots = annotsRef ? pdf.context.lookup(annotsRef) : undefined;
  if (!(annots instanceof PDFArray)) return 0;

  let widgetCount = 0;
  for (let i = 0; i < annots.size(); i++) {
    const annot = pdf.context.lookup(annots.get(i));
    if (annot instanceof PDFDict && annot.get(PDFName.of('Subtype'))?.toString() === '/Widget') {
      widgetCount++;
    }
  }
  return widgetCount;
}
