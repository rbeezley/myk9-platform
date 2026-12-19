import {
  PDFName,
  PDFArray,
  PDFRawStream,
  decodePDFRawStream,
  type PDFDocument,
  type PDFPage,
} from 'pdf-lib';

/**
 * MYK9-3154: drawing white boxes over the AKC template's placeholder text hides it on screen but
 * leaves it in the page's text layer ("x/x/17", "(CLUBS: Remove any days/classes not being
 * offered)"), so search, copy and screen readers still find it. This removes the text runs
 * themselves. A run is one BT..ET block; the template positions each with a `1 0 0 1 x y Tm`.
 */

/** A region in PDF points from the top-left of a page that is `pageHeight` tall. */
export interface TextRegion {
  left: number;
  top: number;
  width: number;
  height: number;
}

const TEXT_RUN = /(?<![A-Za-z])BT\b([\s\S]*?)\bET\b/g;
const TEXT_ORIGIN =
  /(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+Tm/;

function inRegion(x: number, top: number, regions: TextRegion[]): boolean {
  return regions.some(
    r => x >= r.left && x <= r.left + r.width && top >= r.top && top <= r.top + r.height
  );
}

/** The browser has no Buffer, and TextDecoder's latin1 is windows-1252: map bytes one to one. */
function bytesToLatin1(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    out += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return out;
}

function latin1ToBytes(text: string): Uint8Array {
  return Uint8Array.from(text, char => char.charCodeAt(0));
}

/** Removes the text runs whose origin lies in `regions`. Call before drawing anything on the page. */
export function removeTextInRegions(
  doc: PDFDocument,
  page: PDFPage,
  pageHeight: number,
  regions: TextRegion[]
): void {
  const contents = page.node.Contents();
  const streams =
    contents instanceof PDFArray
      ? contents.asArray().map(ref => doc.context.lookup(ref))
      : [contents];
  const source = streams
    .map(stream =>
      stream instanceof PDFRawStream ? bytesToLatin1(decodePDFRawStream(stream).decode()) : ''
    )
    .join('\n');
  const cleaned = source.replace(TEXT_RUN, (run, body: string) => {
    const origin = TEXT_ORIGIN.exec(body);
    if (!origin) return run;
    return inRegion(Number(origin[5]), pageHeight - Number(origin[6]), regions) ? '' : run;
  });
  if (cleaned === source) return;
  const bytes = latin1ToBytes(cleaned);
  page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(bytes)));
}
