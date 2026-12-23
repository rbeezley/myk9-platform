import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import { FieldGuideEntryReceived } from '../FieldGuideEntryReceived';

const mockNavigate = vi.fn();
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return { ...actual, useNavigate: () => mockNavigate };
});

const DOG = {
  id: 'dog-1',
  registeredName: "GCh. Ridgeway's Wandering Trailblazer, CGC",
  callName: 'Cooper',
  classSummary: '3 runs · Excellent Containers · Judge C. Beagles',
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

describe('FieldGuideEntryReceived', () => {
  it('renders the submitted heading', () => {
    render(<FieldGuideEntryReceived {...BASE_PROPS} />);
    expect(screen.getByRole('heading', { name: /entry submitted/i })).toBeTruthy();
  });

  it('names the show, then the dates and town', () => {
    render(<FieldGuideEntryReceived {...BASE_PROPS} place="San Antonio, TX" />);
    expect(screen.getByText('Spring Scent Work Trial')).toBeInTheDocument();
    expect(screen.getByText('12–14 June 2026 · San Antonio, TX')).toBeInTheDocument();
  });

  it('shows the confirmation number once', () => {
    render(<FieldGuideEntryReceived {...BASE_PROPS} />);
    expect(screen.getByText('Confirmation number MK9-000137')).toBeInTheDocument();
  });

  it('leaves the confirmation number out when there is none', () => {
    const { container } = render(
      <FieldGuideEntryReceived {...BASE_PROPS} registrationNumber={null} />
    );
    expect(container.textContent).not.toContain('Confirmation number');
  });

  it("shows the club's logo, and the park emblem when there is none", () => {
    const { rerender } = render(<FieldGuideEntryReceived {...BASE_PROPS} />);
    expect(
      screen.getByRole('img', { name: 'Emblem for Bexar County Kennel Club' })
    ).toBeInTheDocument();
    rerender(
      <FieldGuideEntryReceived {...BASE_PROPS} logoUrl="https://cdn.example.org/logo.png" />
    );
    expect(screen.getByRole('img', { name: 'Bexar County Kennel Club logo' })).toBeInTheDocument();
  });

  it('renders the dog registered name', () => {
    render(<FieldGuideEntryReceived {...BASE_PROPS} />);
    expect(screen.getByText("GCh. Ridgeway's Wandering Trailblazer, CGC")).toBeInTheDocument();
  });

  it('renders the dog call name in curly quotes when supplied', () => {
    render(<FieldGuideEntryReceived {...BASE_PROPS} />);
    expect(screen.getByText(/“Cooper”/)).toBeInTheDocument();
  });

  it('omits the call-name line when null', () => {
    const { container } = render(
      <FieldGuideEntryReceived {...BASE_PROPS} dogs={[{ ...DOG, callName: null }]} />
    );
    expect(container.textContent).not.toContain('“Cooper”');
  });

  it('renders the formatted total', () => {
    render(<FieldGuideEntryReceived {...BASE_PROPS} />);
    expect(screen.getByText('$69.00')).toBeInTheDocument();
  });

  it('disables the print button when onPrintEntryBlank is undefined', () => {
    render(<FieldGuideEntryReceived {...BASE_PROPS} onPrintEntryBlank={undefined} />);
    expect(screen.getByRole('button', { name: /print my entry blank/i })).toBeDisabled();
  });

  it('invokes onPrintEntryBlank when the print button is clicked', async () => {
    const onPrint = vi.fn();
    const user = userEvent.setup();
    render(<FieldGuideEntryReceived {...BASE_PROPS} onPrintEntryBlank={onPrint} />);
    await user.click(screen.getByRole('button', { name: /print my entry blank/i }));
    expect(onPrint).toHaveBeenCalledTimes(1);
  });

  it('navigates home on "Return to dashboard"', async () => {
    const user = userEvent.setup();
    render(<FieldGuideEntryReceived {...BASE_PROPS} />);
    await user.click(screen.getByRole('button', { name: /return to dashboard/i }));
    expect(mockNavigate).toHaveBeenCalledWith('/');
  });

  it('shows the confirmation-date caption when supplied', () => {
    render(<FieldGuideEntryReceived {...BASE_PROPS} />);
    expect(screen.getByText(/we will email you a full confirmation/)).toBeInTheDocument();
  });

  it('scopes its styles under [data-field-guide]', () => {
    const { container } = render(<FieldGuideEntryReceived {...BASE_PROPS} />);
    expect(container.querySelector('[data-field-guide]')).not.toBeNull();
  });
});
