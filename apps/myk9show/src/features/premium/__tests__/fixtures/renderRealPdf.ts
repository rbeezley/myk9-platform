import type { GeneratedPremium } from '@/types/premium-types';

/**
 * Renders a premium to a real PDF with the real @react-pdf engine (the app test setup mocks it
 * down to plain DOM) and reads back what landed on each page: the words, and where. Use it from a
 * test file that starts with `// @vitest-environment node` and calls `vi.unmock('@react-pdf/renderer')`.
 */
export interface PdfWord {
  str: string;
  x: number;
  /** Distance from the top of the page to the top of the word. */
  top: number;
  width: number;
  height: number;
}
export interface PdfPage {
  width: number;
  height: number;
  words: PdfWord[];
}

let fontsPatched = false;

/**
 * Drops Vite's `/@fs` prefix: `/@fs/Users/x/f.ttf` -> `/Users/x/f.ttf` on POSIX, and
 * `/@fs/C:/x/f.ttf` -> `C:/x/f.ttf` on Windows (a leading `/C:/` would resolve to `C:\C:\`).
 */
export const stripFsPrefix = (src: string) =>
  // Vite percent-encodes the path, so a checkout under "AI Projects" arrives as `%20`.
  decodeURI(src)
    .replace(/^\/@fs\/(?=[A-Za-z]:[\\/])/, '')
    .replace(/^\/@fs/, '');

/** Vite turns each font import into `/@fs/<absolute path>`; react-pdf in node reads files by path. */
async function patchFontPaths() {
  if (fontsPatched) return;
  const { Font } = await import('@react-pdf/renderer');
  const register = Font.register.bind(Font);
  Font.register = (descriptor: Parameters<typeof Font.register>[0]) =>
    register({
      ...descriptor,
      ...('fonts' in descriptor && descriptor.fonts
        ? { fonts: descriptor.fonts.map(f => ({ ...f, src: stripFsPrefix(f.src) })) }
        : {}),
    } as Parameters<typeof Font.register>[0]);
  fontsPatched = true;
}

async function bytesOf(element: unknown): Promise<Uint8Array> {
  const { pdf } = await import('@react-pdf/renderer');
  const stream = await pdf(element as never).toBuffer();
  const chunks: Buffer[] = [];
  for await (const chunk of stream as unknown as AsyncIterable<Uint8Array>) {
    chunks.push(Buffer.from(chunk));
  }
  return new Uint8Array(Buffer.concat(chunks));
}

async function toBytes(premium: GeneratedPremium, inkSaver: boolean): Promise<Uint8Array> {
  await patchFontPaths();
  // Imported after the font patch: the templates register their fonts when first loaded.
  const [
    { createElement },
    { AKCPremiumTemplate },
    { UKCPremiumTemplate },
    { ASCAPremiumTemplate },
  ] = await Promise.all([
    import('react'),
    import('../../pdf/AKCPremiumTemplate'),
    import('../../pdf/UKCPremiumTemplate'),
    import('../../pdf/ASCAPremiumTemplate'),
  ]);
  const Template = {
    AKC: AKCPremiumTemplate,
    UKC: UKCPremiumTemplate,
    ASCA: ASCAPremiumTemplate,
  }[premium.org];
  return bytesOf(createElement(Template, { premium, inkSaver }));
}

export async function renderPremiumPages(
  premium: GeneratedPremium,
  inkSaver = false
): Promise<PdfPage[]> {
  return readPages(await toBytes(premium, inkSaver));
}

/** Any other document. Build it after this is called: fonts register when its module loads. */
export async function renderDocumentPages(build: () => Promise<unknown>): Promise<PdfPage[]> {
  await patchFontPaths();
  return readPages(await bytesOf(await build()));
}

/**
 * How many filled shapes a document paints. A ticked box is a filled square, not a glyph, so this
 * is how a test sees ticks on the printed sheet (MYK9-3546).
 */
export async function countDocumentFills(build: () => Promise<unknown>): Promise<number> {
  await patchFontPaths();
  const bytes = await bytesOf(await build());
  const { getDocument, OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({ data: bytes, useSystemFonts: true });
  const doc = await task.promise;
  const fills: number[] = [OPS.fill, OPS.eoFill];
  let count = 0;
  for (let n = 1; n <= doc.numPages; n++) {
    const { fnArray, argsArray } = await (await doc.getPage(n)).getOperatorList();
    count += fnArray.filter(
      (fn, i) => fills.includes(fn) || (fn === OPS.constructPath && fills.includes(argsArray[i][0]))
    ).length;
  }
  await task.destroy();
  return count;
}

async function readPages(bytes: Uint8Array): Promise<PdfPage[]> {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({ data: bytes, useSystemFonts: true });
  const doc = await task.promise;
  const pages: PdfPage[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const [x0, y0, x1, y1] = page.view;
    const height = y1 - y0;
    const content = await page.getTextContent();
    const words: PdfWord[] = content.items.flatMap(item =>
      'str' in item && item.str.trim()
        ? [
            {
              str: item.str,
              x: item.transform[4] - x0,
              top: y1 - (item.transform[5] + item.height),
              width: item.width,
              height: item.height,
            },
          ]
        : []
    );
    pages.push({ width: x1 - x0, height, words });
  }
  await task.destroy();
  return pages;
}
