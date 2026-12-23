import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { buildEntryBlankProps } from '@/features/heritage/entry-blank/buildEntryBlankProps';
import { FieldGuideEntryBlankDocument } from '../FieldGuideEntryBlankDocument';

// Mock @react-pdf/renderer to plain DOM nodes so we can introspect the
// rendered tree with @testing-library. The same pattern is used by the
// Heritage / Headline / Banner entry-blank tests.
// Mock the PDF primitives but preserve the `style` prop on each so we can
// introspect font-family / font-style declarations in the rendered tree.
// Stringify the style as a JSON data-attribute since react-dom rejects
// PDF-only properties (flexDirection, padding shorthands like '6 14', etc).
vi.mock('@react-pdf/renderer', () => {
  const styleAttr = (style: unknown) => (style ? { 'data-style': JSON.stringify(style) } : {});
  return {
    Document: ({ children, style }: { children: ReactNode; style?: unknown }) => (
      <div data-testid="pdf-document" {...styleAttr(style)}>
        {children}
      </div>
    ),
    Page: ({ children, style }: { children: ReactNode; style?: unknown }) => (
      <div data-testid="pdf-page" {...styleAttr(style)}>
        {children}
      </div>
    ),
    View: ({ children, style }: { children?: ReactNode; style?: unknown }) => (
      <div {...styleAttr(style)}>{children}</div>
    ),
    Text: ({ children, style }: { children?: ReactNode; style?: unknown }) => (
      <span {...styleAttr(style)}>{children}</span>
    ),
    Image: () => null,
    Svg: () => null,
    Path: () => null,
    StyleSheet: { create: (s: unknown) => s },
    Font: { register: vi.fn(), registerHyphenationCallback: vi.fn() },
    PDFDownloadLink: ({ children }: { children: (p: { loading: boolean }) => ReactNode }) =>
      children({ loading: false }),
  };
});

const BASE_OPTS = {
  show: {
    name: 'Spring Scent Work Trial',
    start_date: '2026-06-12',
    end_date: '2026-06-14',
    entry_close_date: '2026-06-03',
    pre_entry_fee: 25,
    organization: 'AKC',
  },
  trials: [
    {
      id: 'trial-1',
      date: '2026-06-12',
      trial_number: 'I',
      display_order: 1,
      timezone: 'America/Chicago',
    },
  ],
  classes: [
    {
      id: 'cls-1',
      trial_id: 'trial-1',
      element: 'Containers',
      level: 'Novice',
      name: 'Containers',
    },
  ],
  judges: [{ trial_id: 'trial-1', judgeName: 'C. Beagles' }],
  club: { name: 'Bexar County Kennel Club' },
  secretary: {
    name: 'James Nakamura',
    poBox: 'PO Box 4421',
    cityStateZip: 'San Antonio, TX 78212',
    email: 'secretary@bckc.org',
  },
};

describe('FieldGuideEntryBlankDocument', () => {
  const blank = (opts: Parameters<typeof buildEntryBlankProps>[0] = BASE_OPTS) =>
    render(<FieldGuideEntryBlankDocument {...buildEntryBlankProps(opts)} />);

  it('heads the form with the club, show and dates', () => {
    blank();
    expect(screen.getByText('Spring Scent Work Trial')).toBeTruthy();
    expect(screen.getByText('Official entry blank')).toBeTruthy();
    expect(screen.getAllByText(/Bexar County Kennel Club/).length).toBeGreaterThan(0);
  });

  it('prints the shared form with the judge and where to send it', () => {
    blank();
    expect(screen.getByText('2. Classes entered')).toBeTruthy();
    expect(screen.getByText('C. Beagles')).toBeTruthy();
    expect(screen.getByText('James Nakamura')).toBeTruthy();
  });

  it("uses the public page's faces", () => {
    const { container } = blank();
    expect(container.innerHTML).toContain('National Park');
    expect(container.innerHTML).toContain('Public Sans');
    expect(container.innerHTML).not.toContain('IBM Plex');
  });
});
