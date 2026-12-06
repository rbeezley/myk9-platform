import { render, screen } from '@/test/utils/testUtils';
import type { EntryClass, EntryManagementEntry } from '@/types/entry-management-types';
import { EntryFormClassRefunds } from './entryFormClassRefunds';
import { entryFormClassRefundLabels } from './entryFormClassRefundLabels';

// MYK9-2828: the entry form names the class a one-class desk refund was for.

function entry(
  id: string,
  dogName: string,
  cls: Partial<EntryClass>,
  classRefunded = false
): EntryManagementEntry {
  return {
    id,
    dogName,
    classRefunded,
    classes: [{ id, name: 'Container Novice A', trialId: 't1', trialNumber: '1', ...cls }],
  } as EntryManagementEntry;
}

describe('entryFormClassRefundLabels (MYK9-2828)', () => {
  it('names each class the ledger marks refunded, and no sibling', () => {
    const form = [
      entry('a', 'Bravo', {}, true),
      entry('b', 'Bravo', { name: 'Interior Novice A' }),
    ];
    expect(entryFormClassRefundLabels(form)).toEqual(['Refund: Bravo, Container Novice A']);
  });

  it('names the trial when the form spans two trials', () => {
    const form = [
      entry('a', 'Bravo', {}, true),
      entry('b', 'Bravo', { trialId: 't2', trialNumber: '2' }),
    ];
    expect(entryFormClassRefundLabels(form)).toEqual([
      'Refund: Bravo, Container Novice A (Trial 1)',
    ]);
  });

  it('renders nothing when no class was refunded on its own', () => {
    const { container } = render(<EntryFormClassRefunds entries={[entry('a', 'Bravo', {})]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('lists the labels', () => {
    render(<EntryFormClassRefunds entries={[entry('a', 'Bravo', {}, true)]} />);
    expect(screen.getByRole('list', { name: 'Class refunds' })).toHaveTextContent(
      'Refund: Bravo, Container Novice A'
    );
  });
});
