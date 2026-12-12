import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { PDFDocument, PDFName } from 'pdf-lib';
import type { GeneratedPremium, PremiumStyle } from '../../../types/premium-types';
import { STYLE_TOKENS } from '../pdf/pdfStyles';
import { ENTRY_GRID_ROWS } from '@/features/organization-forms/akcScentWorkEntryForm';
import { akcEntryFormTrials, layoutTrialKey, wrapLabelText } from '../akcEntryFormFill';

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
import { appendAkcEntryForm, premiumHasAkcEntryForm } from '../akcEntryFormAppendix';

// jsdom's Blob has no arrayBuffer(); browsers do.
if (typeof Blob.prototype.arrayBuffer !== 'function') {
  Blob.prototype.arrayBuffer = function arrayBuffer(this: Blob) {
    return new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(this);
    });
  };
}

const TEMPLATE_BYTES = new Uint8Array(
  readFileSync(join(__dirname, '../../../../../../docs/AKC-forms/SW-EntryForm.pdf'))
);
const ALL_STYLES = Object.keys(STYLE_TOKENS) as PremiumStyle[];
const PREMIUM_PAGES = 3;

async function fakePremiumBlob(): Promise<Blob> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < PREMIUM_PAGES; i++) doc.addPage([612, 792]);
  return new Blob([(await doc.save()) as BlobPart], { type: 'application/pdf' });
}

async function pageCount(blob: Blob): Promise<number> {
  return (await PDFDocument.load(await blob.arrayBuffer())).getPageCount();
}

function makePremium(org: string, style: PremiumStyle, trialType = 'Scent Work'): GeneratedPremium {
  return {
    org: org as GeneratedPremium['org'],
    style,
    show: { preEntryFee: 35, dayOfFee: 40 },
    trials: [
      {
        name: 'Trial 1',
        type: trialType,
        date: '2027-05-07',
        classes: [
          { element: 'Container', level: 'Novice', section: null },
          { element: 'Interior', level: 'Master', section: null },
        ],
      },
    ],
  } as unknown as GeneratedPremium;
}

let templatePages: number;

beforeEach(async () => {
  templatePages = (await PDFDocument.load(TEMPLATE_BYTES)).getPageCount();
  toBlobMock.mockReset();
  toBlobMock.mockImplementation(fakePremiumBlob);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(TEMPLATE_BYTES as BlobPart, { status: 200 }))
  );
});

describe('premium PDF ends with the official AKC entry form (MYK9-2057)', () => {
  it('appends the template pages after the last premium page', async () => {
    const out = await appendAkcEntryForm(
      await fakePremiumBlob(),
      makePremium('AKC', 'monogram'),
      async () => TEMPLATE_BYTES
    );
    expect(await pageCount(out)).toBe(PREMIUM_PAGES + templatePages);
    expect(templatePages).toBeGreaterThan(0);
  });

  it.each(ALL_STYLES)('an AKC premium in the %s style ends with the entry form', async style => {
    const out = await renderPremiumPdf('show-1', makePremium('AKC', style), false);
    expect(await pageCount(out)).toBe(PREMIUM_PAGES + templatePages);
  });

  it.each(ALL_STYLES)('a UKC premium in the %s style is unchanged', async style => {
    const out = await renderPremiumPdf('show-1', makePremium('UKC', style), false);
    expect(await pageCount(out)).toBe(PREMIUM_PAGES);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('an ASCA premium is unchanged', async () => {
    const out = await renderPremiumPdf('show-1', makePremium('ASCA', 'monogram'), false);
    expect(await pageCount(out)).toBe(PREMIUM_PAGES);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('an AKC premium with no Scent Work trial is unchanged (the form is the Scent Work one)', () => {
    expect(premiumHasAkcEntryForm(makePremium('AKC', 'monogram', 'Fast CAT'))).toBe(false);
    expect(premiumHasAkcEntryForm(makePremium('AKC', 'monogram'))).toBe(true);
  });

  it('keeps the entry form fillable: its fields survive, and one fills, saves and reopens', async () => {
    const templateFields = (await PDFDocument.load(TEMPLATE_BYTES)).getForm().getFields();
    expect(templateFields.length).toBeGreaterThan(0);

    const out = await appendAkcEntryForm(
      await fakePremiumBlob(),
      makePremium('AKC', 'monogram'),
      async () => TEMPLATE_BYTES
    );
    const doc = await PDFDocument.load(await out.arrayBuffer());
    const form = doc.getForm();
    // Exactly the unused trial rows' checkboxes (rows 2-6) are dropped; every other field stays.
    const unusedRowFields = ENTRY_GRID_ROWS.slice(1).flatMap(row => [
      row.Detective,
      ...Object.values(row)
        .filter((cell): cell is Record<string, string> => typeof cell === 'object')
        .flatMap(levels => Object.values(levels)),
    ]);
    expect(unusedRowFields).toHaveLength(105);
    expect(form.getFields().map(f => f.getName())).toEqual(
      templateFields.map(f => f.getName()).filter(name => !unusedRowFields.includes(name))
    );

    const textField = form.getFields().find(f => f.constructor.name === 'PDFTextField');
    if (!textField) throw new Error('template has no text field');
    form.getTextField(textField.getName()).setText('Willow');
    const reopened = await PDFDocument.load(await doc.save());
    expect(reopened.getForm().getTextField(textField.getName()).getText()).toBe('Willow');
  });

  it('does not advertise the template’s form-only reading order', async () => {
    const template = await PDFDocument.load(TEMPLATE_BYTES);
    expect(template.catalog.get(PDFName.of('StructTreeRoot'))).toBeDefined();

    const out = await appendAkcEntryForm(
      await fakePremiumBlob(),
      makePremium('AKC', 'monogram'),
      async () => TEMPLATE_BYTES
    );
    const doc = await PDFDocument.load(await out.arrayBuffer());
    expect(doc.catalog.get(PDFName.of('StructTreeRoot'))).toBeUndefined();
    expect(doc.catalog.get(PDFName.of('MarkInfo'))).toBeUndefined();
  });

  it('keeps one row of checkboxes per trial and drops the rest', async () => {
    const out = await appendAkcEntryForm(
      await fakePremiumBlob(),
      makePremium('AKC', 'monogram'),
      async () => TEMPLATE_BYTES
    );
    const doc = await PDFDocument.load(await out.arrayBuffer());
    const gridNames = doc
      .getForm()
      .getFields()
      .map(f => f.getName())
      .filter(n => /^(Novice|Advanced|Excellent|Master|Detect)/.test(n));
    // One trial row: 5 elements x 4 levels, plus the Detective box.
    expect(gridNames).toHaveLength(21);
  });
  it('gives a show with more than six trials a further form page per six', async () => {
    const premium = makePremium('AKC', 'monogram');
    premium.trials = Array.from({ length: 7 }, (_, i) => ({
      ...premium.trials[0],
      name: `Trial ${i + 1}`,
    }));
    expect(premiumHasAkcEntryForm(premium)).toBe(true);
    const out = await appendAkcEntryForm(
      await fakePremiumBlob(),
      premium,
      async () => TEMPLATE_BYTES
    );
    expect(await pageCount(out)).toBe(PREMIUM_PAGES + 2 * templatePages);
  });

  it('gives only the Scent Work trials of a mixed-sport AKC show a row', () => {
    const premium = makePremium('AKC', 'monogram');
    premium.trials = [
      { ...premium.trials[0], name: 'Trial 1', type: 'Fast CAT' },
      { ...premium.trials[0], name: 'Trial 2', type: 'scent_work' },
    ];
    expect(akcEntryFormTrials(premium).map(t => t.name)).toEqual(['Trial 2']);
  });

  it('wraps the full trial name into the label cell, so same-day trials stay apart', async () => {
    const font = await (await PDFDocument.create()).embedFont('Helvetica');
    const am = wrapLabelText('Saturday AM', font, 6.5, 34);
    const pm = wrapLabelText('Saturday PM', font, 6.5, 34);
    expect(am.join(' ')).toBe('Saturday AM');
    expect(pm.join(' ')).toBe('Saturday PM');
    expect(am).not.toEqual(pm);
    // A word wider than the cell breaks inside it rather than being cut off.
    expect(wrapLabelText('Supercalifragilistic', font, 6.5, 38).join('')).toBe(
      'Supercalifragilistic'
    );
  });

  it('prints every trial name in full in the key, shrinking the type to fit', async () => {
    const font = await (await PDFDocument.create()).embedFont('Helvetica');
    const entries = [
      '1 Saturday AM',
      '2 Saturday PM',
      '3 Saturday Morning Novice and Advanced Scent Work Trial 1',
      '4 Saturday Morning Novice and Advanced Scent Work Trial 2',
    ];
    const { size, lines } = layoutTrialKey(entries, font, 24);
    // Nothing is cut: the words of every entry are all there, and the lines fit the room.
    expect(lines.join(' ').replace(/\s+/g, ' ')).toBe(entries.join('  ·  ').replace(/\s+/g, ' '));
    expect(lines.length * (size + 1)).toBeLessThanOrEqual(24);
    for (const line of lines) expect(font.widthOfTextAtSize(line, size)).toBeLessThanOrEqual(340);
  });

  it('moves the trial key to its own page when six long names do not fit the form band', async () => {
    const premium = makePremium('AKC', 'monogram');
    const longName = 'Saturday Morning Novice and Advanced Scent Work Qualifying Trial';
    premium.trials = Array.from({ length: 6 }, (_, i) => ({
      ...premium.trials[0],
      name: `${longName} ${longName} ${i + 1}`,
    }));
    const out = await appendAkcEntryForm(
      await fakePremiumBlob(),
      premium,
      async () => TEMPLATE_BYTES
    );
    // The premium, the form, and one key page.
    expect(await pageCount(out)).toBe(PREMIUM_PAGES + templatePages + 1);
    // Short names keep their key on the form: no extra page.
    const short = await appendAkcEntryForm(
      await fakePremiumBlob(),
      makePremium('AKC', 'monogram'),
      async () => TEMPLATE_BYTES
    );
    expect(await pageCount(short)).toBe(PREMIUM_PAGES + templatePages);
  });

  it('survives a trial name WinAnsi cannot encode, inline and on the key pages (MYK9-1952)', async () => {
    const premium = makePremium('AKC', 'monogram');
    premium.trials = [{ ...premium.trials[0], name: '1 Łódź Trial' }];
    const out = await appendAkcEntryForm(
      await fakePremiumBlob(),
      premium,
      async () => TEMPLATE_BYTES
    );
    expect(await pageCount(out)).toBe(PREMIUM_PAGES + templatePages);

    const longName = 'Łódź Saturday Morning Novice and Advanced Scent Work Qualifying Trial';
    premium.trials = Array.from({ length: 6 }, (_, i) => ({
      ...premium.trials[0],
      name: `${longName} ${longName} ${i + 1} 🐕`,
    }));
    const long = await appendAkcEntryForm(
      await fakePremiumBlob(),
      premium,
      async () => TEMPLATE_BYTES
    );
    expect(await pageCount(long)).toBe(PREMIUM_PAGES + templatePages + 1);
  });

  it('puts the premium first and the entry form last', async () => {
    const premium = await PDFDocument.create();
    for (let i = 0; i < PREMIUM_PAGES; i++) premium.addPage([500 + i, 700]);
    const out = await appendAkcEntryForm(
      new Blob([(await premium.save()) as BlobPart], { type: 'application/pdf' }),
      makePremium('AKC', 'monogram'),
      async () => TEMPLATE_BYTES
    );
    const widths = (await PDFDocument.load(await out.arrayBuffer()))
      .getPages()
      .map(p => Math.round(p.getWidth()));
    expect(widths.slice(0, PREMIUM_PAGES)).toEqual([500, 501, 502]);
    expect(widths).toHaveLength(PREMIUM_PAGES + templatePages);
  });

  it('reads the trial types as stored (most AKC trials are `scent_work`)', () => {
    for (const type of ['scent_work', 'Scent Work', 'Scent Work Nationals', 'scent-work']) {
      expect(premiumHasAkcEntryForm(makePremium('AKC', 'monogram', type))).toBe(true);
    }
    expect(premiumHasAkcEntryForm(makePremium('AKC', 'monogram', 'nosework'))).toBe(false);
  });
});
