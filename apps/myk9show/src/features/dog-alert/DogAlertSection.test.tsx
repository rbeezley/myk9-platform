import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@/test/utils/testUtils';
import { DogAlertSection } from './DogAlertSection';

const updateDog = vi.fn();
const canEdit = vi.fn(() => true);

vi.mock('@/hooks/useDogStoreCompat', () => ({
  useDogStoreCompat: () => ({
    dogs: [{ id: 'a', name: 'Rex', callName: 'Rex', alertBehavior: 'Sits' }],
    updateDog,
  }),
}));
vi.mock('@/hooks/queries/useCanEditDog', () => ({ useCanEditDog: () => canEdit() }));
vi.mock('@/store/trialStore', () => ({
  useTrialStore: (select: (s: unknown) => unknown) =>
    select({ trials: [{ id: 't', registryId: 'UKC' }] }),
}));
vi.mock('@/components/shows/RegistrationWorkflow/useHandlerClassInfo', () => ({
  useHandlerClassInfo: () => new Map([['c', { trialId: 't', level: 'Master' }]]),
}));

const selections = [{ dogId: 'a', trialId: 't', selectedClasses: [{ classId: 'c' }] }];

describe('DogAlertSection (MYK9-3828)', () => {
  beforeEach(() => {
    updateDog.mockReset().mockResolvedValue({});
    canEdit.mockReturnValue(true);
  });

  it('shows the remembered alert and saves a change when the box is left', async () => {
    render(<DogAlertSection classSelections={selections} />);
    const box = screen.getByLabelText('How Rex alerts');
    expect(box).toHaveValue('Sits');

    fireEvent.change(box, { target: { value: '  Paws the box ' } });
    fireEvent.blur(box);

    await waitFor(() =>
      expect(updateDog).toHaveBeenCalledWith('a', { alertBehavior: 'Paws the box' })
    );
  });

  it('lets go of a saved draft so a later synced value shows', async () => {
    render(<DogAlertSection classSelections={selections} />);
    const box = screen.getByLabelText('How Rex alerts');
    fireEvent.change(box, { target: { value: 'Barks' } });
    fireEvent.blur(box);

    // The mocked store still holds 'Sits', standing in for a value synced after the save.
    await waitFor(() => expect(box).toHaveValue('Sits'));
  });

  it('writes nothing when nothing changed', () => {
    render(<DogAlertSection classSelections={selections} />);
    fireEvent.blur(screen.getByLabelText('How Rex alerts'));
    expect(updateDog).not.toHaveBeenCalled();
  });

  it('says so when the save fails', async () => {
    updateDog.mockResolvedValue(null);
    render(<DogAlertSection classSelections={selections} />);
    const box = screen.getByLabelText('How Rex alerts');
    fireEvent.change(box, { target: { value: 'Barks' } });
    fireEvent.blur(box);
    expect(await screen.findByRole('alert')).toHaveTextContent('not saved');
  });

  it('drops the error when the saved value is put back', async () => {
    updateDog.mockResolvedValue(null);
    render(<DogAlertSection classSelections={selections} />);
    const box = screen.getByLabelText('How Rex alerts');
    fireEvent.change(box, { target: { value: 'Barks' } });
    fireEvent.blur(box);
    await screen.findByRole('alert');

    fireEvent.change(box, { target: { value: 'Sits' } });
    fireEvent.blur(box);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('is read only for someone who cannot edit the dog', () => {
    canEdit.mockReturnValue(false);
    render(<DogAlertSection classSelections={selections} />);
    expect(screen.getByLabelText('How Rex alerts')).toBeDisabled();
  });
});
