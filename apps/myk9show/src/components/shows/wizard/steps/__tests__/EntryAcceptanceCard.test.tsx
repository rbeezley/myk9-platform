/**
 * MYK9-3185: the Limits step offers the entry method and waitlist, stores the choice in the wizard,
 * hides the size box until waitlists are on, and Review shows only a non-default choice.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { useWizardStore } from '@/store/wizardStore';
import { DEFAULT_ENTRY_ACCEPTANCE } from '@/store/wizardStore.entryAcceptance';
import { EntryAcceptanceCard } from '../EntryAcceptanceCard';
import { ReviewEntryAcceptance } from '../ReviewEntryAcceptance';

beforeEach(() => {
  useWizardStore.setState({ entryAcceptance: DEFAULT_ENTRY_ACCEPTANCE, isDirty: false });
});

describe('EntryAcceptanceCard', () => {
  it('starts as first received with no waitlist and no size box', () => {
    render(<EntryAcceptanceCard />);
    expect(screen.getByRole('switch', { name: 'Allow waitlists' })).not.toBeChecked();
    expect(screen.queryByLabelText('Waitlist size')).not.toBeInTheDocument();
  });

  it('turning waitlists on stores it and shows the size box, which keeps digits only', () => {
    render(<EntryAcceptanceCard />);
    fireEvent.click(screen.getByRole('switch', { name: 'Allow waitlists' }));
    expect(useWizardStore.getState().entryAcceptance?.allowWaitlists).toBe(true);
    expect(useWizardStore.getState().isDirty).toBe(true);
    fireEvent.change(screen.getByLabelText('Waitlist size'), { target: { value: '1a2' } });
    expect(screen.getByLabelText('Waitlist size')).toHaveValue('12');
    expect(useWizardStore.getState().entryAcceptance?.waitlistLimit).toBe(12);
    fireEvent.change(screen.getByLabelText('Waitlist size'), { target: { value: '' } });
    expect(useWizardStore.getState().entryAcceptance?.waitlistLimit).toBeNull();
  });
});

describe('Waitlist size zeros', () => {
  it('never keeps a zero: 0 is no limit and leading zeros are dropped', () => {
    render(<EntryAcceptanceCard />);
    fireEvent.click(screen.getByRole('switch', { name: 'Allow waitlists' }));
    const box = screen.getByLabelText('Waitlist size');
    fireEvent.change(box, { target: { value: '0' } });
    expect(box).toHaveValue('');
    expect(useWizardStore.getState().entryAcceptance?.waitlistLimit).toBeNull();
    fireEvent.change(box, { target: { value: '007' } });
    expect(box).toHaveValue('7');
    expect(useWizardStore.getState().entryAcceptance?.waitlistLimit).toBe(7);
  });

  it('abandoned size with waitlists off leaves Review and the save with the defaults', async () => {
    const { isDefaultEntryAcceptance } = await import('@/store/wizardStore.entryAcceptance');
    expect(
      isDefaultEntryAcceptance({
        entryMethod: 'first_received',
        allowWaitlists: false,
        waitlistLimit: 12,
      })
    ).toBe(true);
  });
});

describe('ReviewEntryAcceptance', () => {
  it('shows nothing for the defaults', () => {
    const { container } = render(<ReviewEntryAcceptance onEdit={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('states a random draw with a sized waitlist', () => {
    useWizardStore.setState({
      entryAcceptance: { entryMethod: 'random_draw', allowWaitlists: true, waitlistLimit: 8 },
    });
    render(<ReviewEntryAcceptance onEdit={vi.fn()} />);
    expect(screen.getByText('Entry method: Random draw')).toBeInTheDocument();
    expect(screen.getByText(/Waitlist: On, up to 8 dogs/)).toBeInTheDocument();
  });
});

describe('draw dates (MYK9-3270)', () => {
  const window = {
    entryOpenDate: '2027-02-01',
    entryOpenTime: '08:00',
    entryCloseDate: '2027-03-15',
    entryCloseTime: '23:59',
  };
  const drawn = { entryMethod: 'random_draw', allowWaitlists: false, waitlistLimit: null } as const;

  beforeEach(() => {
    useWizardStore.setState(state => ({ show: { ...state.show, ...window } }));
  });

  it('offers the draw dates only for a random draw', () => {
    render(<EntryAcceptanceCard />);
    expect(screen.queryByTestId('wizard-draw-dates')).not.toBeInTheDocument();
    useWizardStore.setState({ entryAcceptance: drawn });
    render(<EntryAcceptanceCard />);
    expect(screen.getByLabelText('Draw period ends')).toBeInTheDocument();
  });

  it('stores the draw period end with the usual closing time, and clearing it clears both', () => {
    useWizardStore.setState({ entryAcceptance: drawn });
    render(<EntryAcceptanceCard />);
    fireEvent.change(screen.getByLabelText('Draw period ends'), {
      target: { value: '2027-03-01' },
    });
    expect(useWizardStore.getState().entryAcceptance).toMatchObject({
      drawCloseDate: '2027-03-01',
      drawCloseTime: '23:59',
    });
    fireEvent.change(screen.getByLabelText('Draw period ends'), { target: { value: '' } });
    expect(useWizardStore.getState().entryAcceptance).toMatchObject({
      drawCloseDate: null,
      drawCloseTime: null,
    });
  });

  it('refuses a draw period under 7 days after entries open', () => {
    useWizardStore.setState({ entryAcceptance: { ...drawn, drawCloseDate: '2027-02-05' } });
    render(<EntryAcceptanceCard />);
    expect(screen.getByRole('alert')).toHaveTextContent(/at least 7 days/);
  });

  it('stores the held day', () => {
    useWizardStore.setState({ entryAcceptance: drawn });
    render(<EntryAcceptanceCard />);
    fireEvent.change(screen.getByLabelText('Day the draw is held'), {
      target: { value: '2027-03-16' },
    });
    expect(useWizardStore.getState().entryAcceptance?.drawHeldOn).toBe('2027-03-16');
  });

  it('Review flags a window under 7 days even with no draw period set, and is quiet when long enough', () => {
    useWizardStore.setState(state => ({
      entryAcceptance: drawn,
      show: { ...state.show, entryCloseDate: '2027-02-04' },
    }));
    const { unmount } = render(<ReviewEntryAcceptance onEdit={vi.fn()} />);
    expect(screen.getByTestId('review-draw-window-problem')).toHaveTextContent(/at least 7 days/);
    unmount();
    useWizardStore.setState(state => ({ show: { ...state.show, entryCloseDate: '2027-03-15' } }));
    render(<ReviewEntryAcceptance onEdit={vi.fn()} />);
    expect(screen.queryByTestId('review-draw-window-problem')).not.toBeInTheDocument();
  });

  const halfTyped = (box: HTMLElement) =>
    Object.defineProperty(box, 'validity', { value: { badInput: true }, configurable: true });

  it('a half-typed date changes nothing stored, says so, and goes back to the stored date on blur', () => {
    useWizardStore.setState({
      entryAcceptance: { ...drawn, drawCloseDate: '2027-03-01', drawCloseTime: '18:00' },
    });
    render(<EntryAcceptanceCard />);
    const box = screen.getByLabelText('Draw period ends');
    halfTyped(box);
    fireEvent.change(box, { target: { value: '' } });
    expect(useWizardStore.getState().entryAcceptance).toMatchObject({
      drawCloseDate: '2027-03-01',
      drawCloseTime: '18:00',
    });
    expect(screen.getByRole('alert')).toHaveTextContent('Enter the whole date and time');
    fireEvent.blur(box);
    expect(box).toHaveValue('2027-03-01');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('a date cleared segment by segment with no further change event is cleared on blur', () => {
    useWizardStore.setState({
      entryAcceptance: { ...drawn, drawCloseDate: '2027-03-01', drawCloseTime: '18:00' },
    });
    render(<EntryAcceptanceCard />);
    const box = screen.getByLabelText('Draw period ends');
    halfTyped(box);
    fireEvent.change(box, { target: { value: '' } });
    // Last segment deleted: complete and empty, and the browser raised no change event.
    Object.defineProperty(box, 'validity', { value: { badInput: false }, configurable: true });
    fireEvent.blur(box);
    expect(useWizardStore.getState().entryAcceptance).toMatchObject({
      drawCloseDate: null,
      drawCloseTime: null,
    });
  });

  it('a half-typed held day keeps the stored day and shows it again on blur', () => {
    useWizardStore.setState({ entryAcceptance: { ...drawn, drawHeldOn: '2027-03-16' } });
    render(<EntryAcceptanceCard />);
    const box = screen.getByLabelText('Day the draw is held');
    halfTyped(box);
    fireEvent.change(box, { target: { value: '' } });
    expect(useWizardStore.getState().entryAcceptance?.drawHeldOn).toBe('2027-03-16');
    fireEvent.blur(box);
    expect(box).toHaveValue('2027-03-16');
  });

  it('clearing the default closing time puts the default back in the box on blur', () => {
    useWizardStore.setState({
      entryAcceptance: { ...drawn, drawCloseDate: '2027-03-01', drawCloseTime: '23:59' },
    });
    render(<EntryAcceptanceCard />);
    const box = screen.getByLabelText('Draw period ending time');
    fireEvent.change(box, { target: { value: '' } });
    fireEvent.blur(box);
    expect(box).toHaveValue('23:59');
    expect(useWizardStore.getState().entryAcceptance?.drawCloseTime).toBe('23:59');
  });

  it('a half-typed date in an empty box is emptied on blur, not left showing segments', () => {
    useWizardStore.setState({ entryAcceptance: drawn });
    render(<EntryAcceptanceCard />);
    const box = screen.getByLabelText('Day the draw is held') as HTMLInputElement;
    halfTyped(box);
    fireEvent.change(box, { target: { value: '' } });
    // The native box is still showing typed segments (its value reads empty).
    const resets: string[] = [];
    Object.defineProperty(box, 'value', {
      get: () => '',
      set: v => resets.push(String(v)),
      configurable: true,
    });
    fireEvent.blur(box);
    expect(useWizardStore.getState().entryAcceptance?.drawHeldOn ?? null).toBeNull();
    // The box was half typed: the native segments are cleared by assigning the empty value.
    expect(resets).toEqual(['']);
  });
});
