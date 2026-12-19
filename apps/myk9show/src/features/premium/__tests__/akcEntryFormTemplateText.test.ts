// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { PDFDocument } from 'pdf-lib';
import type { GeneratedPremium, PremiumStyle } from '../../../types/premium-types';
import { STYLE_TOKENS } from '../pdf/pdfStyles';

const toBlobMock = vi.fn();
vi.mock('@react-pdf/renderer', () => ({
  pdf: () => ({ toBlob: toBlobMock }),
  Document: () => null,
  Font: { register: vi.fn() },
  StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('@/services/database/supabaseClient', () => ({ supabase: {} }));
vi.mock('../pdf/AKCPremiumTemplate', () => ({ AKCPremiumTemplate: () => null }));
vi.mock('../pdf/UKCPremiumTemplate', () => ({ UKCPremiumTemplate: () => null }));

import { renderPremiumPdf } from '../publishPremium';

/**
 * MYK9-3154: the entry form appended to every AKC premium must not carry the AKC template's
 * placeholder text ("x/x/17", the club instruction prompts) in its text layer, not only hide it
 * behind white boxes.
 */
const TEMPLATE_BYTES = new Uint8Array(
  readFileSync(join(__dirname, '../../../../../../docs/AKC-forms/SW-EntryForm.pdf'))
);
const ALL_STYLES = Object.keys(STYLE_TOKENS) as PremiumStyle[];

function makePremium(style: PremiumStyle, trialCount: number): GeneratedPremium {
  return {
    org: 'AKC',
    style,
    show: { preEntryFee: 35, dayOfFee: 40 },
    trials: Array.from({ length: trialCount }, (_, i) => ({
      name: `Trial ${i + 1}`,
      type: 'Scent Work',
      date: `2027-05-0${i + 1}`,
      classes: [{ element: 'Container', level: 'Novice', section: null }],
    })),
  } as unknown as GeneratedPremium;
}

async function extractText(blob: Blob): Promise<string> {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({
    data: new Uint8Array(await blob.arrayBuffer()),
    useSystemFonts: true,
  });
  const doc = await task.promise;
  const parts: string[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const content = await (await doc.getPage(n)).getTextContent();
    for (const item of content.items) if ('str' in item) parts.push(item.str);
  }
  await task.destroy();
  return parts.join(' ');
}

beforeEach(() => {
  toBlobMock.mockReset();
  toBlobMock.mockImplementation(async () => {
    const doc = await PDFDocument.create();
    doc.addPage([612, 792]);
    return new Blob([(await doc.save()) as BlobPart], { type: 'application/pdf' });
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(TEMPLATE_BYTES as BlobPart, { status: 200 }))
  );
});

describe('AKC entry form appendix has no template placeholder text (MYK9-3154)', () => {
  it('the untouched template still carries the placeholders (guards the test itself)', async () => {
    const text = await extractText(new Blob([TEMPLATE_BYTES as BlobPart]));
    expect(text).toContain('x/x/17');
    expect(text).toContain('CLUBS');
    expect(text).toContain('Use remaining space');
  });

  it.each(ALL_STYLES)(
    'the %s style: placeholders gone, the show data and form kept',
    async style => {
      const text = await extractText(
        await renderPremiumPdf('show-1', makePremium(style, 1), false)
      );
      expect(text).not.toMatch(/x\/x\/17/);
      expect(text).not.toMatch(/CLUBS/);
      expect(text).not.toMatch(/Remove any/);
      expect(text).not.toMatch(/Use remaining space/);
      expect(text).toContain('5/1/27');
      expect(text).toContain('Entry fee per class');
      expect(text).toContain('OFFICIAL SCENT WORK ENTRY FORM');
      expect(text).toContain('If entering Novice, please circle A or B.');
    }
  );

  it('an unused trial row leaves no label or class text behind', async () => {
    const text = await extractText(
      await renderPremiumPdf('show-1', makePremium('monogram', 1), false)
    );
    // One trial row keeps its five Novice cells (plus the "If entering Novice" line); the other
    // five rows are gone from the text.
    expect(text.match(/Novice/g)?.length).toBe(6);
    expect(text.match(/Master/g)?.length).toBe(6);
    expect(text).not.toMatch(/Fri\.,|Sun\.,|Trial 2/);
  });

  it('a seven-trial show (a second form copy) is clean too', async () => {
    const text = await extractText(
      await renderPremiumPdf('show-1', makePremium('monogram', 7), false)
    );
    expect(text).not.toMatch(/x\/x\/17|CLUBS|Use remaining space/);
    expect(text).toContain('5/7/27');
    // Two form pages: 6 + 1 trial rows of 5 Master cells, plus one more mention on each page.
    expect(text.match(/Master/g)?.length).toBe(37);
  });

  it('a full six-trial form is clean too', async () => {
    const text = await extractText(
      await renderPremiumPdf('show-1', makePremium('monogram', 6), false)
    );
    expect(text).not.toMatch(/x\/x\/17|CLUBS|Use remaining space/);
    expect(text).toContain('5/6/27');
  });
});
