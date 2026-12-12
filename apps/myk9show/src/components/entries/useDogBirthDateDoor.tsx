/**
 * The door behind the entry form checklist's "Add date of birth" (MYK9-2648): the dog's own Edit
 * panel, the same one the dog profile uses, so there is no second dog editor. Render `dialogs`
 * once beside the checklist. Reads the replica-backed roster and saves through the roster's
 * offline-first `updateDog`.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { DogEditPanel } from '@/components/panels/edit/DogEditPanel';
import { convertDogToDogInput } from '@/components/dogs/DogDetailsMain/utils';
import { useAuthContext, getPrimaryRole } from '@/hooks/useAuthContext';
import { useDogStoreCompat } from '@/hooks/useDogStoreCompat';
import { useUserStore } from '@/store/userStore';
import { dogsWithoutBirthDate } from '@/features/dogs/birthDate';
import type { BirthDateDoor } from './management/formChecklist';

export function useDogBirthDateDoor({ rosterEnabled = true }: { rosterEnabled?: boolean } = {}): {
  door: BirthDateDoor;
  dialogs: ReactNode;
} {
  // `rosterEnabled` false holds the full roster read back until the page's own entries are shown
  // (MYK9-2975); until then no dog is reported missing a date.
  const { dogs, isReady, updateDog } = useDogStoreCompat({ enabled: rosterEnabled });
  const people = useUserStore(state => state.people);
  const { getUserRoles } = useAuthContext();
  const [editingId, setEditingId] = useState<string | null>(null);

  // A roster that has not loaded says nothing: no dog is "missing" until it is known.
  const missing = useMemo(
    () => (isReady ? dogsWithoutBirthDate(dogs) : new Set<string>()),
    [dogs, isReady]
  );
  const editing = editingId ? dogs.find(dog => dog.id === editingId) : undefined;

  const dialogs = editing ? (
    <DogEditPanel
      open
      onClose={() => setEditingId(null)}
      dogId={editing.id}
      dogName={editing.callName || ''}
      initialDogData={editing}
      userRole={getPrimaryRole(getUserRoles())}
      people={people}
      onSave={async updated => {
        await updateDog(editing.id, convertDogToDogInput(updated, editing));
        setEditingId(null);
      }}
    />
  ) : null;

  return { door: { missing, open: setEditingId }, dialogs };
}
