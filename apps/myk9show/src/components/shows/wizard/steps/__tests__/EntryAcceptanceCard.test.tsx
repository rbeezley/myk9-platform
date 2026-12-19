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
