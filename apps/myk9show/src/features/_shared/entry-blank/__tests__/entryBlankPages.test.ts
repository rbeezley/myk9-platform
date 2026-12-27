// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  countDocumentFills,
  renderDocumentPages,
  type PdfPage,
} from '@/features/premium/__tests__/fixtures/renderRealPdf';
import { buildEntryBlankProps } from '@/features/heritage/entry-blank/buildEntryBlankProps';

vi.unmock('@react-pdf/renderer');

const ELEMENTS = ['Container', 'Interior', 'Exterior', 'Buried'];
const LEVELS = ['Novice', 'Advanced', 'Excellent', 'Master'];

function options(registryId: string, trialCount: number) {
  const trials = Array.from({ length: trialCount }, (_, i) => ({
    id: `t${i}`,
    date: `2027-03-${19 + Math.floor(i / 2)}`,
    display_order: i + 1,
    registry_id: registryId,
  }));
  return {
    show: {
      id: 's1',
      name: 'Spring Scent Work Trial',
      start_date: '2027-03-19T00:00:00+00:00',
      end_date: '2027-03-21T00:00:00+00:00',
      entry_close_date: '2027-03-05T00:00:00+00:00',
      pre_entry_fee: 25,
    },
    trials,
    classes: trials.flatMap(t =>
      ELEMENTS.flatMap(element =>
        LEVELS.flatMap(level =>
          (level === 'Novice' ? ['A', 'B'] : ['']).map(section => ({
            id: `${t.id}-${element}-${level}${section}`,
            trial_id: t.id,
            element,
            level,
            section,
          }))
        )
      )
    ),
    judges: [],
    club: { name: 'Bexar County Kennel Club' },
    secretary: {
      name: 'James Nakamura',
      poBox: 'P.O. Box 12',
      cityStateZip: 'San Antonio, TX 78201',
      email: 'secretary@example.org',
      emailSubject: 'Entry',
    },
  };
}

type Style =
  | 'poster'
  | 'magazine'
  | 'monogram'
  | 'fieldGuide'
  | 'heritage'
  | 'gazette'
  | 'headline'
  | 'banner';

async function render(
  style: Style,
  registryId: string,
  trials: number,
  long = false,
  judgeName?: string
) {
  const plain = options(registryId, trials);
  const base = judgeName
    ? { ...plain, judges: plain.trials.map(t => ({ trial_id: t.id, judgeName })) }
    : plain;
  const props = buildEntryBlankProps(
    long
      ? {
          ...base,
          show: { ...base.show, name: LONG_SHOW },
          club: { name: LONG_CLUB },
        }
      : base
  );
  const pages = await renderDocumentPages(async () => {
    const { createElement } = await import('react');
    const Blank = {
      poster: async () =>
        (await import('@/features/poster/entry-blank/PosterEntryBlankDocument'))
          .PosterEntryBlankDocument,
      magazine: async () =>
        (await import('@/features/magazine/entry-blank/MagazineEntryBlankDocument'))
          .MagazineEntryBlankDocument,
      monogram: async () =>
        (await import('@/features/monogram/entry-blank/MonogramEntryBlankDocument'))
          .MonogramEntryBlankDocument,
      fieldGuide: async () =>
        (await import('@/features/fieldGuide/entry-blank/FieldGuideEntryBlankDocument'))
          .FieldGuideEntryBlankDocument,
      heritage: async () =>
        (await import('@/features/heritage/entry-blank/HeritageEntryBlankDocument'))
          .HeritageEntryBlankDocument,
      gazette: async () =>
        (await import('@/features/gazette/entry-blank/GazetteEntryBlankDocument'))
          .GazetteEntryBlankDocument,
      headline: async () =>
        (await import('@/features/headline/entry-blank/HeadlineEntryBlankDocument'))
          .HeadlineEntryBlankDocument,
      banner: async () =>
        (await import('@/features/banner/entry-blank/BannerEntryBlankDocument'))
          .BannerEntryBlankDocument,
    }[style];
    return createElement(await Blank(), props);
  });
  return { pages, props };
}

const squash = (text: string) => text.replace(/[\s-]+/g, '');
const textOf = (pages: PdfPage[]) => squash(pages.flatMap(p => p.words.map(w => w.str)).join(''));

const LONG_SHOW =
  'The Twenty-Fifth Anniversary Invitational Winter Scent Work Classic and Versatility Weekend';
const LONG_CLUB = 'The Greater Northeastern Oklahoma and Southwestern Missouri Scent Work Club';

describe.each([
  'poster',
  'magazine',
  'monogram',
  'fieldGuide',
  'heritage',
  'gazette',
  'headline',
  'banner',
] as const)('%s entry blank on paper', style => {
  it.each([
    ['AKC', 2],
    ['UKC', 2],
    ['ASCA', 2],
    ['AKC', 6],
    ['ASCA', 6],
  ])(
    '%s with %i trials: whole agreement, nothing off the page, at most two pages',
    async (registryId, trials) => {
      const { pages, props } = await render(style, registryId, trials);
      console.log(style, registryId, trials, 'pages', pages.length);
      expect(pages.length).toBeLessThanOrEqual(2);
      for (const page of pages) {
        for (const word of page.words) {
          expect(word.top + word.height).toBeLessThanOrEqual(page.height);
          expect(word.top).toBeGreaterThanOrEqual(0);
          expect(word.x).toBeGreaterThanOrEqual(0);
          expect(word.x + word.width).toBeLessThanOrEqual(page.width);
        }
      }
      const text = textOf(pages);
      expect(text).toContain(squash(props.agreementText));
      expect(text).toContain(squash('Where to send it'));
    },
    30_000
  );

  // MYK9-3644: the longer judge line must not push a blank onto a third page.
  it.each(['Judge to be announced', 'Pat Donovan, some to be announced'])(
    'stays on two pages with "%s" on six trials',
    async judgeName => {
      const { pages } = await render(style, 'ASCA', 6, false, judgeName);
      expect(pages.length).toBeLessThanOrEqual(2);
    },
    30_000
  );

  it('keeps a very long show and club name on the sheet', async () => {
    const { pages } = await render(style, 'AKC', 4, true);
    expect(pages.length).toBeLessThanOrEqual(2);
    for (const page of pages) {
      for (const word of page.words) {
        expect(word.x + word.width).toBeLessThanOrEqual(page.width);
        expect(word.top + word.height).toBeLessThanOrEqual(page.height);
      }
    }
  }, 30_000);
});

// MYK9-3546: the Banner blank's ticks were a glyph its font does not have, so none printed.
describe('a filled Banner entry blank', () => {
  const fills = (checked: boolean) =>
    countDocumentFills(async () => {
      const { createElement } = await import('react');
      const { BannerEntryBlankDocument } =
        await import('@/features/banner/entry-blank/BannerEntryBlankDocument');
      const base = buildEntryBlankProps(options('UKC', 2));
      const { rows } = base.classGrid;
      // The first plain box the grid draws, and the first one split into Novice A and B.
      const boxes = rows[0]!.cells.flat();
      const first = boxes.find(box => box.offered && !box.sections);
      const split = boxes.find(box => box.sections);
      expect(split?.sections?.map(section => section.label)).toEqual(['A', 'B']);
      return createElement(BannerEntryBlankDocument, {
        ...base,
        classGrid: {
          ...base.classGrid,
          rows: rows.map(row => ({
            ...row,
            cells: row.cells.map(cell =>
              cell.map(box => {
                if (box === first) return { ...box, checked };
                if (box !== split) return box;
                const [a, b] = box.sections!;
                return { ...box, sections: [{ ...a!, checked }, b!] };
              })
            ),
          })),
        },
        fees: { ...base.fees, paymentMethod: checked ? ('check' as const) : null },
      });
    });

  it('paints ticked class boxes, Novice A included, and the payment box', async () => {
    expect(await fills(true)).toBe((await fills(false)) + 3);
  }, 30_000);
});
