// MYK9-3488: every style's entry blank prints a trial's saved event number beside that trial.
import { describe, expect, it, vi } from 'vitest';

import { BannerEntryBlankDocument } from '@/features/banner/entry-blank/BannerEntryBlankDocument';
import { FieldGuideEntryBlankDocument } from '@/features/fieldGuide/entry-blank/FieldGuideEntryBlankDocument';
import { GazetteEntryBlankDocument } from '@/features/gazette/entry-blank/GazetteEntryBlankDocument';
import { HeadlineEntryBlankDocument } from '@/features/headline/entry-blank/HeadlineEntryBlankDocument';
import { buildEntryBlankProps } from '@/features/heritage/entry-blank/buildEntryBlankProps';
import { HeritageEntryBlankDocument } from '@/features/heritage/entry-blank/HeritageEntryBlankDocument';
import { MagazineEntryBlankDocument } from '@/features/magazine/entry-blank/MagazineEntryBlankDocument';
import { MonogramEntryBlankDocument } from '@/features/monogram/entry-blank/MonogramEntryBlankDocument';
import { PosterEntryBlankDocument } from '@/features/poster/entry-blank/PosterEntryBlankDocument';
import { render } from '@/test/utils/testUtils';

vi.mock('@react-pdf/renderer', () => ({
  Document: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  Page: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  View: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  Text: ({ children }: { children?: React.ReactNode }) => <span>{children}</span>,
  Image: () => null,
  Svg: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  Path: () => null,
  Line: () => null,
  Rect: () => null,
  Circle: () => null,
  StyleSheet: { create: (s: unknown) => s },
  Font: { register: vi.fn(), registerHyphenationCallback: vi.fn() },
}));

const trial = (id: string, numeral: string, eventNumber: string | null) => ({
  id,
  date: '2026-06-12',
  trial_number: numeral,
  event_number: eventNumber,
});

const props = buildEntryBlankProps({
  show: { name: 'Spring Trial', start_date: '2026-06-12', end_date: '2026-06-13' },
  trials: [
    trial('t1', 'ONE', ' 2026000001 '),
    trial('t2', 'TWO', '2026000002'),
    trial('t3', 'THREE', '  '),
  ],
  classes: [],
  judges: [],
  club: { name: 'Bexar County Kennel Club' },
  secretary: {},
});

const DOCUMENTS = {
  heritage: <HeritageEntryBlankDocument {...props} />,
  poster: <PosterEntryBlankDocument {...props} />,
  magazine: <MagazineEntryBlankDocument {...props} />,
  gazette: <GazetteEntryBlankDocument {...props} />,
  banner: <BannerEntryBlankDocument {...props} accentColor="#0d4d4f" />,
  headline: <HeadlineEntryBlankDocument {...props} />,
  monogram: <MonogramEntryBlankDocument {...props} />,
  fieldGuide: <FieldGuideEntryBlankDocument {...props} />,
};

const NUMERALS = ['ONE', 'TWO', 'THREE'];

/** The nearest block around `element` that names a trial: that is the element's own row. */
function rowNumerals(element: Element): string[] {
  for (let node: Element | null = element; node; node = node.parentElement) {
    const named = NUMERALS.filter(numeral => node.textContent?.includes(numeral));
    if (named.length > 0) return named;
  }
  return [];
}

describe.each(Object.entries(DOCUMENTS))('%s entry blank event numbers', (_style, document) => {
  it('prints each saved number in its own trial’s row, and none for a blank one', () => {
    const { container } = render(document);
    const printed = [...container.querySelectorAll('span')].filter(span =>
      span.textContent?.startsWith('Event number')
    );
    const rows = printed.map(span => [span.textContent, rowNumerals(span)]);
    expect(new Set(rows.map(row => JSON.stringify(row)))).toEqual(
      new Set([
        JSON.stringify(['Event number 2026000001', ['ONE']]),
        JSON.stringify(['Event number 2026000002', ['TWO']]),
      ])
    );
  });
});
