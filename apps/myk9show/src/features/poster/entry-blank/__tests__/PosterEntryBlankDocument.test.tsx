import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PosterEntryBlankDocument } from '../PosterEntryBlankDocument';
import { buildEntryBlankProps } from '@/features/heritage/entry-blank/buildEntryBlankProps';

// ─── Mock @react-pdf/renderer ─────────────────────────────────────────────────
vi.mock('@react-pdf/renderer', () => ({
  Document: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="pdf-document">{children}</div>
  ),
  Page: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="pdf-page">{children}</div>
  ),
  View: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  Text: ({ children }: { children?: React.ReactNode }) => <span>{children}</span>,
  Image: () => null,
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
    day_of_show_fee: 22,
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
    {
      id: 'trial-2',
      date: '2026-06-13',
      trial_number: 'II',
      display_order: 2,
      timezone: 'America/Chicago',
    },
  ],
  classes: [
    { id: 'c-1', trial_id: 'trial-1', element: 'Containers', level: 'Novice', name: 'C' },
    { id: 'c-2', trial_id: 'trial-1', element: 'Interiors', level: 'Excellent', name: 'I' },
  ],
  judges: [
    { trial_id: 'trial-1', judgeName: 'C. Beagles' },
    { trial_id: 'trial-2', judgeName: 'M. Whitfield' },
  ],
  club: { name: 'Bexar County Kennel Club' },
  secretary: {
    name: 'James Nakamura',
    poBox: 'PO Box 4421',
    cityStateZip: 'San Antonio, TX 78212',
    email: 'secretary@bckc.org',
  },
};

describe('PosterEntryBlankDocument', () => {
  const renderBlank = (opts: Parameters<typeof buildEntryBlankProps>[0] = BASE_OPTS) =>
    render(<PosterEntryBlankDocument {...buildEntryBlankProps(opts)} />);

  it('renders a pdf-document root', () => {
    renderBlank();
    expect(screen.getByTestId('pdf-document')).toBeTruthy();
  });

  it('prints where to mail it', () => {
    renderBlank();
    expect(screen.getByText('James Nakamura')).toBeTruthy();
    expect(screen.getByText('secretary@bckc.org')).toBeTruthy();
  });

  it('numbers the trials from the data', () => {
    renderBlank();
    expect(screen.getByText('I')).toBeTruthy();
    expect(screen.getByText('II')).toBeTruthy();
  });

  it('heads the blank with the club and show', () => {
    renderBlank();
    expect(screen.getAllByText(/Bexar County Kennel Club/).length).toBeGreaterThan(0);
    expect(screen.getByText(BASE_OPTS.show.name)).toBeTruthy();
  });

  it('has all six sections', () => {
    renderBlank();
    for (const title of [
      '1. Particulars of the dog',
      '2. Classes entered',
      '3. Owner and handler',
      '4. Fees tendered',
      '5. Agreement and signature',
      '6. Where to send it',
    ]) {
      expect(screen.getByText(title)).toBeTruthy();
    }
  });

  it('prints one class grid with each trial and judge', () => {
    renderBlank();
    expect(screen.getByText('Trial and judge')).toBeTruthy();
    expect(screen.getByText('C. Beagles')).toBeTruthy();
    expect(screen.getByText('M. Whitfield')).toBeTruthy();
    expect(screen.getByText(/N Novice, A Advanced, E Excellent, M Master/)).toBeTruthy();
  });

  it('states only the fee checkout charges', () => {
    renderBlank();
    expect(
      screen.getByText('Entry fee · $25.00 or $22.00 per class by entry date, see the premium list')
    ).toBeTruthy();
    expect(screen.queryByText(/each additional/i)).toBeNull();
  });

  it('prints the agreement the registry supplies', () => {
    const props = buildEntryBlankProps(BASE_OPTS);
    render(<PosterEntryBlankDocument {...props} agreementText="First part. Second part." />);
    expect(screen.getByText('First part. Second part.')).toBeTruthy();
  });
});
