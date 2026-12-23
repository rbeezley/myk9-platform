import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import { MagazineEntryReceived } from '../MagazineEntryReceived';

// ─── Mocks ────────────────────────────────────────────────────────────────────

const mockNavigate = vi.fn();
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return { ...actual, useNavigate: () => mockNavigate };
});

// ─── Fixture ──────────────────────────────────────────────────────────────────

const DOG = {
  id: 'dog-1',
  registeredName: "GCh. Ridgeway's Wandering Cooper, CGC",
  callName: 'Cooper',
  classSummary: 'Excellent · Containers, Interiors, Buried',
};

const BASE_PROPS = {
  showName: 'Spring Scent Work Trial',
  clubName: 'Bexar County Kennel Club',
  dateRange: '12–14 June 2026',
  dogs: [DOG],
  totalFeesFormatted: '$69.00',
  totalLabel: 'Total · Paid by check',
  registrationNumber: 'MK9-000137',
  fullConfirmationNote:
    'Once the show secretary accepts your entry, we will email you a full confirmation with your armband number, judge and directions.',
};

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('MagazineEntryReceived', () => {
  it('renders the submitted heading', () => {
    render(<MagazineEntryReceived {...BASE_PROPS} />);
    expect(screen.getByRole('heading', { name: /submitted/i })).toBeTruthy();
  });

  it('renders the submitted kicker when registrationNumber present', () => {
    render(<MagazineEntryReceived {...BASE_PROPS} />);
    const confirmationKicker = screen.getByText(/Submitted · Confirmation number MK9-000137/);
    expect(confirmationKicker).toBeTruthy();
    expect(confirmationKicker).not.toHaveStyle('text-transform: uppercase');
  });

  it('renders bare submitted kicker when registrationNumber is null', () => {
    render(<MagazineEntryReceived {...BASE_PROPS} registrationNumber={null} />);
    expect(screen.getByText('Submitted')).toBeTruthy();
  });

  it('renders club, show, and date range', () => {
    render(<MagazineEntryReceived {...BASE_PROPS} />);
    expect(screen.getByText('Bexar County Kennel Club')).toBeTruthy();
    expect(screen.getByText('Spring Scent Work Trial')).toBeTruthy();
    expect(screen.getByText('12–14 June 2026')).toBeTruthy();
  });

  it("shows the club's logo, and its initials when there is none", () => {
    const { rerender } = render(<MagazineEntryReceived {...BASE_PROPS} logoUrl="/logo.png" />);
    expect(screen.getByAltText('Bexar County Kennel Club logo')).toBeTruthy();
    rerender(<MagazineEntryReceived {...BASE_PROPS} />);
    expect(screen.getByTestId('club-emblem')).toBeTruthy();
  });

  it('renders the dog registered name and call name', () => {
    render(<MagazineEntryReceived {...BASE_PROPS} />);
    expect(screen.getByText(/GCh\. Ridgeway/)).toBeTruthy();
    expect(
      screen.getAllByText(
        (_, el) => el?.tagName === 'P' && (el.textContent ?? '').includes('Cooper')
      ).length
    ).toBeGreaterThan(0);
  });

  it('renders class summary', () => {
    render(<MagazineEntryReceived {...BASE_PROPS} />);
    expect(
      screen.getAllByText(
        (_, el) => el?.tagName === 'P' && (el.textContent ?? '').includes('Excellent · Containers')
      ).length
    ).toBeGreaterThan(0);
  });

  it('renders the total fees', () => {
    render(<MagazineEntryReceived {...BASE_PROPS} />);
    expect(screen.getByText('$69.00')).toBeTruthy();
  });

  it('renders the confirmation label when registrationNumber is set', () => {
    render(<MagazineEntryReceived {...BASE_PROPS} />);
    expect(screen.getAllByText(/Confirmation number MK9-000137/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Entry №/)).not.toBeTruthy();
    expect(screen.queryByText(/Registration #/)).not.toBeTruthy();
  });

  it('renders the payment label instead of "Confirmation number" when no number', () => {
    render(<MagazineEntryReceived {...BASE_PROPS} registrationNumber={null} />);
    expect(screen.getByText('Total · Paid by check')).toBeTruthy();
  });

  it('renders confirmation date caption', () => {
    render(<MagazineEntryReceived {...BASE_PROPS} />);
    expect(screen.getByText(/we will email you a full confirmation/)).toBeTruthy();
  });

  it('renders "Print my entry blank" button enabled when handler is provided', () => {
    render(<MagazineEntryReceived {...BASE_PROPS} onPrintEntryBlank={() => {}} />);
    const btn = screen.getByRole('button', { name: /print my entry blank/i });
    expect(btn).toBeTruthy();
    expect((btn as HTMLButtonElement).disabled).toBe(false);
  });

  it('disables print button when no handler is provided', () => {
    render(<MagazineEntryReceived {...BASE_PROPS} />);
    expect(
      (screen.getByRole('button', { name: /print my entry blank/i }) as HTMLButtonElement).disabled
    ).toBe(true);
  });

  it('calls onPrintEntryBlank when print button clicked', async () => {
    const onPrint = vi.fn();
    render(<MagazineEntryReceived {...BASE_PROPS} onPrintEntryBlank={onPrint} />);
    await userEvent.click(screen.getByRole('button', { name: /print my entry blank/i }));
    expect(onPrint).toHaveBeenCalledOnce();
  });

  it('navigates home when "Return to dashboard" is clicked', async () => {
    render(<MagazineEntryReceived {...BASE_PROPS} />);
    await userEvent.click(screen.getByRole('button', { name: /return to dashboard/i }));
    expect(mockNavigate).toHaveBeenCalledWith('/');
  });
});
