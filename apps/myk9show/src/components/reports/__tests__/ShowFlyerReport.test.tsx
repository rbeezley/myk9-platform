import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { ShowFlyerReport } from '../ShowFlyerReport';

vi.mock('qrcode.react', () => ({
  QRCodeSVG: ({ value }: { value: string }) => <svg data-testid="qr" data-value={value} />,
}));

// A real UUID whose generated exhibitor passcode we can check is rendered
const SHOW_ID = '550e8400-e29b-41d4-a716-446655440000';

const baseProps = {
  showId: SHOW_ID,
  showName: 'Spring Scent Trial 2026',
  clubName: 'Bay Area Nose Work Club',
  showDates: '2026-04-12 – 2026-04-13',
  entries: [],
  sortOrder: '',
};

describe('ShowFlyerReport', () => {
  it('renders the show name on page 1', () => {
    render(<ShowFlyerReport {...baseProps} />);
    expect(screen.getByText('Spring Scent Trial 2026')).toBeInTheDocument();
  });

  it('renders the club name', () => {
    render(<ShowFlyerReport {...baseProps} />);
    expect(screen.getByText(/Bay Area Nose Work Club/)).toBeInTheDocument();
  });

  it('renders the show dates', () => {
    render(<ShowFlyerReport {...baseProps} />);
    expect(screen.getByText(/2026-04-12/)).toBeInTheDocument();
  });

  it('renders the myK9Show brand on both pages', () => {
    render(<ShowFlyerReport {...baseProps} />);
    const brandEls = screen.getAllByText('myK9Show');
    expect(brandEls.length).toBeGreaterThanOrEqual(2);
  });

  it('renders an exhibitor passcode', () => {
    render(<ShowFlyerReport {...baseProps} />);
    // The passcode label appears at least once (also referenced in page 2 guide text)
    const labels = screen.getAllByText('Exhibitor Passcode');
    expect(labels.length).toBeGreaterThan(0);
    // A non-empty passcode value is rendered inside .flyer-passcode-value
    const el = document.querySelector('.flyer-passcode-value');
    expect(el?.textContent?.trim().length).toBeGreaterThan(0);
  });

  it('renders the getting-started guide on page 2', () => {
    render(<ShowFlyerReport {...baseProps} />);
    expect(screen.getByText('Getting Started at the Show')).toBeInTheDocument();
  });

  it('renders the show-access URL reference', () => {
    render(<ShowFlyerReport {...baseProps} />);
    expect(screen.getAllByText(/myk9show\.com\/at-show/).length).toBeGreaterThan(0);
  });

  it('shows an error state when showId is missing', () => {
    const props = { ...baseProps, showId: undefined };
    render(<ShowFlyerReport {...props} />);
    expect(screen.getByText(/Show ID is required/)).toBeInTheDocument();
  });

  it('renders without optional clubName and showDates', () => {
    const props = { ...baseProps, clubName: undefined, showDates: undefined };
    render(<ShowFlyerReport {...props} />);
    expect(screen.getByText('Spring Scent Trial 2026')).toBeInTheDocument();
  });

  describe('day-of entry QR (MYK9-3065)', () => {
    it('prints no entry QR when the show does not take day-of entries', () => {
      render(<ShowFlyerReport {...baseProps} />);
      expect(screen.queryByText('Scan to enter today')).not.toBeInTheDocument();
    });

    it('prints the entry QR, the close, and the refusal line when it does', () => {
      render(
        <ShowFlyerReport
          {...baseProps}
          dayOfEntry={{
            enterUrl: `https://myk9show.com/shows/${SHOW_ID}/register`,
            closes: 'Saturday, April 12, 2026, 8:00 AM Pacific',
          }}
        />
      );
      expect(screen.getByText('Scan to enter today')).toBeInTheDocument();
      const values = screen.getAllByTestId('qr').map(qr => qr.getAttribute('data-value'));
      expect(values).toContain(`https://myk9show.com/shows/${SHOW_ID}/register`);
      expect(values).toHaveLength(2);
      expect(
        screen.getByText(/close Saturday, April 12, 2026, 8:00 AM Pacific/)
      ).toBeInTheDocument();
      expect(screen.getByText(/the form no longer takes entries/)).toBeInTheDocument();
    });
  });
});
