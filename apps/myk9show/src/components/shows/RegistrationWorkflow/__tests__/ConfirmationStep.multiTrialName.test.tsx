/**
 * MYK9-3669: the wizard keeps one selection per dog, whose `trialId` is only the
 * last trial picked, so every class was labelled with that one trial.
 */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@/test/utils/testUtils';
import { downloadFile } from '@/lib/export';
import { ConfirmationStep } from '../ConfirmationStep';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';

vi.mock('@/lib/export', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/export')>()),
  downloadFile: vi.fn(),
}));
vi.mock('@/hooks/useDogStoreCompat', () => ({
  useDogStoreCompat: () => ({ dogs: [{ id: 'dog-1', name: 'Rover', callName: 'Rover' }] }),
}));
vi.mock('@/store/showStore', () => ({
  useShowStore: () => ({ shows: [{ id: 'show-1', name: 'Fall Trial', startDate: '2026-10-10' }] }),
}));
vi.mock('@/store/trialStore', () => ({
  useTrialStore: () => ({
    trials: [
      { id: 'trial-1', name: 'Saturday Trial 1' },
      { id: 'trial-2', name: 'Sunday Trial 2' },
    ],
  }),
}));
vi.mock('@/hooks/useClassStoreCompat', () => ({
  useClassStoreCompat: () => ({
    classes: [
      { id: 'class-t1', trialId: 'trial-1', className: 'Container Novice' },
      { id: 'class-t2', trialId: 'trial-2', className: 'Interior Novice' },
    ],
  }),
}));
vi.mock('../RegistrationManagementPanel', () => ({
  RegistrationManagementPanel: () => null,
}));

const props = {
  registrationNumber: 'REG-001',
  selectedDogs: ['dog-1'],
  classSelections: [
    {
      dogId: 'dog-1',
      // The last trial picked.
      trialId: 'trial-2',
      selectedClasses: [{ classId: 'class-t1' }, { classId: 'class-t2' }],
    },
  ],
  documents: [] as File[],
  paymentMethod: 'check',
  paymentStatus: PaymentStatus.PENDING,
  entryStatus: EntryStatus.PENDING,
  totalFees: 0,
  showId: 'show-1',
};

describe('ConfirmationStep trial names for a dog in two trials', () => {
  it('shows each class with its own trial on the confirmation screen', () => {
    render(<ConfirmationStep {...props} />);

    expect(screen.getByText(/Container Novice/).nextElementSibling).toHaveTextContent(
      'Saturday Trial 1'
    );
    expect(screen.getByText(/Interior Novice/).nextElementSibling).toHaveTextContent(
      'Sunday Trial 2'
    );
  });

  it('shows each class with its own trial on the downloaded receipt', () => {
    render(<ConfirmationStep {...props} />);

    fireEvent.click(screen.getByRole('button', { name: /download receipt/i }));

    expect(downloadFile).toHaveBeenCalledWith(
      expect.stringMatching(
        /Container Novice[^<]*<\/td>\s*<td[^>]*>Saturday Trial 1<[\s\S]*Interior Novice[^<]*<\/td>\s*<td[^>]*>Sunday Trial 2</
      ),
      'receipt-REG-001.html',
      'text/html'
    );
  });
});
