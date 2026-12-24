// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { renderDocumentPages } from '@/features/premium/__tests__/fixtures/renderRealPdf';
import { buildEntryBlankProps } from '@/features/heritage/entry-blank/buildEntryBlankProps';
import type { EntryBlankProps } from '@/features/heritage/entry-blank/types';

vi.unmock('@react-pdf/renderer');

const DOCUMENTS = {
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
  banner: async () =>
    (await import('@/features/banner/entry-blank/BannerEntryBlankDocument'))
      .BannerEntryBlankDocument,
  headline: async () =>
    (await import('@/features/headline/entry-blank/HeadlineEntryBlankDocument'))
      .HeadlineEntryBlankDocument,
};

/** Enough trials that every style runs past its first page. */
function blankProps(): EntryBlankProps {
  const trials = Array.from({ length: 24 }, (_, i) => ({
    id: `t${i}`,
    date: '2027-03-19',
    display_order: i + 1,
    registry_id: 'AKC',
  }));
  const props = buildEntryBlankProps({
    show: {
      name: 'Spring Scent Work Trial',
      start_date: '2027-03-19T00:00:00+00:00',
      end_date: '2027-03-21T00:00:00+00:00',
      entry_close_date: '2027-03-05T00:00:00+00:00',
      pre_entry_fee: 25,
    },
    trials,
    classes: trials.map(t => ({
      id: `${t.id}-c`,
      trial_id: t.id,
      element: 'Container',
      level: 'Novice',
      section: 'A',
    })),
    judges: [],
    club: { name: 'Bexar County Kennel Club' },
    secretary: {},
  });
  return { ...props, agreementText: 'I agree to the rules of the trial. '.repeat(60).trim() };
}

const FILLED = {
  registeredName: 'Summit Ridge Nutmeg',
  callName: 'Nutmeg',
  registrationNumber: 'SR12345601',
};
const squash = (text: string) => text.replace(/[\s-]+/g, '');

async function laterPages(style: keyof typeof DOCUMENTS, props: EntryBlankProps) {
  const pages = await renderDocumentPages(async () => {
    const { createElement } = await import('react');
    return createElement(await DOCUMENTS[style](), props);
  });
  expect(pages.length).toBeGreaterThan(1);
  return pages.map(page => ({ ...page, text: squash(page.words.map(w => w.str).join('')) }));
}

describe.each(Object.keys(DOCUMENTS) as (keyof typeof DOCUMENTS)[])(
  '%s entry blank, later pages',
  style => {
    it('names the show and dog on every page after the first, and not on the first', async () => {
      const props = blankProps();
      const [first, ...rest] = await laterPages(style, {
        ...props,
        dog: { ...props.dog, ...FILLED },
      });
      const label = squash(`Dog: ${FILLED.registeredName}`);
      expect(first!.text).not.toContain(label);
      for (const page of rest) {
        expect(page.text).toContain(squash(props.showTitle));
        expect(page.text).toContain(label);
        expect(page.text).toContain(squash(`AKC reg. no.: ${FILLED.registrationNumber}`));
        // Above the form's own text and clear of the edge a home printer cannot reach.
        const labelWord = page.words.find(w => w.str.startsWith('Dog:'))!;
        expect(labelWord.top).toBeGreaterThanOrEqual(18);
        expect(labelWord.top).toBeLessThan(70);
        for (const word of page.words) {
          expect(word.top + word.height).toBeLessThanOrEqual(page.height);
        }
      }
    }, 30_000);

    it('prints lines to write on when the blank is empty', async () => {
      const [, ...rest] = await laterPages(style, blankProps());
      for (const page of rest) {
        expect(page.text).toContain('Dog:______');
        expect(page.text).toContain('AKCreg.no.:______');
      }
    }, 30_000);
  }
);
