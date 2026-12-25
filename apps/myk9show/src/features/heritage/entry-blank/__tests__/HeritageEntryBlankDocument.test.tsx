import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { HeritageEntryBlankDocument } from '../HeritageEntryBlankDocument';
import { buildEntryBlankProps } from '../buildEntryBlankProps';

// ─── Mock @react-pdf/renderer ─────────────────────────────────────────────────
vi.mock('@react-pdf/renderer', () => ({
  Document: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="pdf-document">{children}</div>
  ),
  Page: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="pdf-page">{children}</div>
  ),
  View: ({ children, style: _s }: { children?: React.ReactNode; style?: unknown }) => (
    <div>{children}</div>
  ),
  Text: ({ children, style: _s }: { children?: React.ReactNode; style?: unknown }) => (
    <span>{children}</span>
  ),
  Image: () => null,
  Svg: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  Path: () => null,
  StyleSheet: { create: (s: unknown) => s },
  Font: { register: vi.fn(), registerHyphenationCallback: vi.fn() },
  PDFDownloadLink: ({ children }: { children: (p: { loading: boolean }) => React.ReactNode }) =>
    children({ loading: false }),
}));

// ─── Fixture ──────────────────────────────────────────────────────────────────

const BASE_OPTS = {
  show: {
    name: 'Spring Scent Work Trial',
    start_date: '2026-06-12',
    end_date: '2026-06-14',
    entry_close_date: '2026-06-03',
    pre_entry_fee: 25,
    day_of_show_fee: 28,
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

describe('HeritageEntryBlankDocument', () => {
  it('renders a pdf-document root', () => {
    const props = buildEntryBlankProps(BASE_OPTS);
    render(<HeritageEntryBlankDocument {...props} />);
    expect(screen.getByTestId('pdf-document')).toBeTruthy();
  });

  it('renders club name in the header', () => {
    const props = buildEntryBlankProps(BASE_OPTS);
    render(<HeritageEntryBlankDocument {...props} />);
    expect(screen.getAllByText(/Bexar County Kennel Club/).length).toBeGreaterThan(0);
  });

  it('numbers the sections and asks for one level per element', () => {
    const props = buildEntryBlankProps(BASE_OPTS);
    render(<HeritageEntryBlankDocument {...props} />);
    expect(screen.getByText('1. Particulars of the dog')).toBeTruthy();
    expect(screen.getByText('2. Classes entered')).toBeTruthy();
    expect(screen.getByText('3. Owner and handler')).toBeTruthy();
    expect(screen.getByText(/Mark one level for each element entered/)).toBeTruthy();
    expect(screen.getByText('how many')).toBeTruthy();
  });

  it('renders the agreement section with certify text', () => {
    const props = buildEntryBlankProps(BASE_OPTS);
    render(<HeritageEntryBlankDocument {...props} />);
    // First paragraph of AKC agreement starts with "I certify"
    const matches = screen.getAllByText(/I certify/i);
    expect(matches.length).toBeGreaterThan(0);
  });

  it('renders secretary name in mail panel', () => {
    const props = buildEntryBlankProps(BASE_OPTS);
    render(<HeritageEntryBlankDocument {...props} />);
    expect(screen.getByText('James Nakamura')).toBeTruthy();
  });

  it('renders trial judge name in the class grid', () => {
    const props = buildEntryBlankProps(BASE_OPTS);
    render(<HeritageEntryBlankDocument {...props} />);
    expect(screen.getByText('C. Beagles')).toBeTruthy();
  });

  it('names only the ways the club takes a paper entry (MYK9-3496)', () => {
    const props = buildEntryBlankProps({
      ...BASE_OPTS,
      secretary: { ...BASE_OPTS.secretary, methods: { mail: false, email: true } },
    });
    render(<HeritageEntryBlankDocument {...props} />);
    expect(screen.queryByText('Mail with payment')).toBeNull();
    expect(screen.getByText('Email a PDF to')).toBeTruthy();
  });
});
