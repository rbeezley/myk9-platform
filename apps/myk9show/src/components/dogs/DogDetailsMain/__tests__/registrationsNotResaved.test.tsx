/**
 * MYK9-3569: the panel cannot edit registrations here, so the ones it opened with
 * must not be saved back over a correction made since.
 */
import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import type { Dog } from '@/types/dog-types';
import { UserRole } from '@/types/auth-types';
import DogDialogs from '../DogDialogs';

vi.mock('@/services/LoggingService', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('@/hooks/queries/useCanEditDog', () => ({ useCanChangeDogOwner: () => true }));

const dog: Dog = {
  id: 'dog-1',
  name: 'Juniper',
  callName: 'Juni',
  breed: 'Border Collie',
  sex: 'female',
  gender: 'Female',
  ownerId: 'owner-1',
  registrations: [
    {
      organization: 'AKC',
      registrationNumber: 'SR123',
      registeredName: 'Stale Name',
      breed: 'Border Collie',
      status: 'Active',
    },
  ] as Dog['registrations'],
};

describe('dog page Edit Dog save (MYK9-3569)', () => {
  it('does not send the registrations the form opened with', async () => {
    const onUpdate = vi.fn().mockResolvedValue(dog);
    const user = userEvent.setup();
    render(
      <DogDialogs
        dog={dog}
        isEditPanelOpen
        canDelete={false}
        isPhotoDialogOpen={false}
        photoPreview={null}
        isPhotoDragging={false}
        isSavingPhoto={false}
        showCelebration={false}
        userRole={UserRole.EXHIBITOR}
        people={[]}
        onEditPanelClose={() => {}}
        onPhotoDialogOpen={() => {}}
        onPhotoDrop={() => {}}
        onPhotoDragOver={() => {}}
        onPhotoDragLeave={() => {}}
        onPhotoFileInput={() => {}}
        onPhotoSave={async () => true}
        onSetUpdatedDog={() => {}}
        onSetShowCelebration={() => {}}
        onSetRecentUpdate={() => {}}
        onSetIsEditPanelOpen={() => {}}
        onUpdate={onUpdate}
      />
    );
    const callName = await screen.findByDisplayValue('Juni', {}, { timeout: 30_000 });
    await user.clear(callName);
    await user.type(callName, 'June');
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() =>
      expect(onUpdate).toHaveBeenCalledWith('dog-1', expect.objectContaining({ callName: 'June' }))
    );
    expect(onUpdate.mock.calls[0]?.[1]).not.toHaveProperty('registrations');
  }, 60_000);
});
