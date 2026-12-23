import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import { MonogramEntryReceived } from '../MonogramEntryReceived';

const mockNavigate = vi.fn();
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return { ...actual, useNavigate: () => mockNavigate };
});

const DOG = {
  id: 'dog-1',
  registeredName: "CH Cedarwood's Risen On Pointe RN",
  callName: 'Pointe',
  classSummary: '3 runs · Excellent Containers, Excellent Interiors · Judge Mrs. Beagles',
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

describe('MonogramEntryReceived', () => {
  it('renders the submitted heading', () => {
    render(<MonogramEntryReceived {...BASE_PROPS} />);
    expect(screen.getByRole('heading', { name: /submitted/i })).toBeTruthy();
  });

  it('displays the club name', () => {
    render(<MonogramEntryReceived {...BASE_PROPS} />);
    expect(screen.getByText('Bexar County Kennel Club')).toBeInTheDocument();
  });

  it('displays the show name and date range', () => {
    render(<MonogramEntryReceived {...BASE_PROPS} />);
    expect(screen.getByText('Spring Scent Work Trial')).toBeInTheDocument();
    expect(screen.getByText('12–14 June 2026')).toBeInTheDocument();
  });

  it('renders the dog registered name', () => {
    render(<MonogramEntryReceived {...BASE_PROPS} />);
    expect(screen.getByText("CH Cedarwood's Risen On Pointe RN")).toBeInTheDocument();
  });

  it('renders the dog call name in quotes when provided', () => {
    render(<MonogramEntryReceived {...BASE_PROPS} />);
    expect(screen.getByText(/“Pointe”/)).toBeInTheDocument();
  });

  it('omits the call-name line when null', () => {
    render(<MonogramEntryReceived {...BASE_PROPS} dogs={[{ ...DOG, callName: null }]} />);
    expect(screen.queryByText(/“/)).toBeNull();
  });

  it('renders the class summary line', () => {
    render(<MonogramEntryReceived {...BASE_PROPS} />);
    expect(screen.getByText(/Excellent Containers/)).toBeInTheDocument();
  });

  it('renders the confirmation label when registrationNumber is supplied', () => {
    render(<MonogramEntryReceived {...BASE_PROPS} />);
    expect(screen.getByText(/Confirmation number MK9-000137/)).toBeInTheDocument();
    expect(screen.queryByText(/Entry №/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Registration #/)).not.toBeInTheDocument();
  });

  it('falls back to the payment label when no registration number', () => {
    render(<MonogramEntryReceived {...BASE_PROPS} registrationNumber={null} />);
    expect(screen.getByText('Total · Paid by check')).toBeInTheDocument();
  });

  it('renders the total fees amount', () => {
    render(<MonogramEntryReceived {...BASE_PROPS} />);
    expect(screen.getByText('$69.00')).toBeInTheDocument();
  });

  it('disables the "Print my entry blank" button when no handler is supplied', () => {
    render(<MonogramEntryReceived {...BASE_PROPS} onPrintEntryBlank={undefined} />);
    const btn = screen.getByRole('button', { name: /print my entry blank/i });
    expect(btn).toBeDisabled();
  });

  it('invokes onPrintEntryBlank when the print button is clicked', async () => {
    const onPrint = vi.fn();
    const user = userEvent.setup();
    render(<MonogramEntryReceived {...BASE_PROPS} onPrintEntryBlank={onPrint} />);
    await user.click(screen.getByRole('button', { name: /print my entry blank/i }));
    expect(onPrint).toHaveBeenCalledTimes(1);
  });

  it('navigates home when "Return to dashboard" is clicked', async () => {
    const user = userEvent.setup();
    render(<MonogramEntryReceived {...BASE_PROPS} />);
    await user.click(screen.getByRole('button', { name: /return to dashboard/i }));
    expect(mockNavigate).toHaveBeenCalledWith('/');
  });

  it('shows the confirmation-date caption when supplied', () => {
    render(<MonogramEntryReceived {...BASE_PROPS} />);
    expect(screen.getByText(/we will email you a full confirmation/)).toBeInTheDocument();
  });

  it("sets the club's initials in the ring when it has no logo", () => {
    render(<MonogramEntryReceived {...BASE_PROPS} />);
    // Bexar County Kennel Club → "BCKC"
    expect(screen.getByTestId('monogram-ring')).toHaveTextContent('BCKC');
  });

  it("shows the club's logo in place of the initials", () => {
    render(<MonogramEntryReceived {...BASE_PROPS} logoUrl="https://example.org/logo.png" />);
    expect(screen.getByRole('img', { name: 'Bexar County Kennel Club logo' })).toBeInTheDocument();
    expect(screen.queryByTestId('monogram-ring')).toBeNull();
  });

  it('scopes its styles under [data-monogram]', () => {
    const { container } = render(<MonogramEntryReceived {...BASE_PROPS} />);
    expect(container.querySelector('[data-monogram]')).not.toBeNull();
  });
});
