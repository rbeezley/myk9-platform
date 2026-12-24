// MYK9-3488: every style's entry blank prints a trial's saved event number beside that trial.
import { render } from '@testing-library/react';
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
  trials: [trial('t1', 'I', ' 2026000001 '), trial('t2', 'II', '  ')],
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
  banner: <BannerEntryBlankDocument {...props} brandColor="#0d4d4f" />,
  headline: <HeadlineEntryBlankDocument {...props} />,
  monogram: <MonogramEntryBlankDocument {...props} />,
  fieldGuide: <FieldGuideEntryBlankDocument {...props} />,
};

describe.each(Object.entries(DOCUMENTS))('%s entry blank event numbers', (_style, document) => {
  it('prints the saved number beside its trial, and nothing for a blank one', () => {
    const { container } = render(document);
    expect(container.textContent).toContain('Event number 2026000001');
    expect(container.textContent?.replace(/Event number 2026000001/g, '')).not.toContain(
      'Event number'
    );
  });
});
