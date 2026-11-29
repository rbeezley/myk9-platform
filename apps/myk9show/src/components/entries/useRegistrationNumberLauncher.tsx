/**
 * The one launcher for a held dog's registration number (MYK9-1162, MYK9-2591).
 *
 * "Registration number needed" rows and the entry form checklist's "Add number" both
 * open the dog's own Add registration panel through this hook, so there is a single
 * implementation and no second dog editor. Render `dialogs` once beside the buttons.
 */
import { useState, type ReactNode } from 'react';
import { notifications } from '@/lib/notifications';
import DogRegistrationDialogs from '@/components/dogs/DogDetails/Registrations/DogRegistrationDialogs';
import { registrationMatchesOrganization, toDogRegistrationLike } from '@/features/dogs/identity';
import type { Dog, Registration } from '@/types/dog-types';

/** The dog's registration for this registry, if it has one. */
function registryRegistration(dog: Dog, registryId: string): Registration | undefined {
  return dog.registrations?.find(registration =>
    registrationMatchesOrganization(toDogRegistrationLike(registration), registryId)
  );
}

export function useRegistrationNumberLauncher(): {
  requestNumber: (dog: Dog, registryId: string) => void;
  dialogs: ReactNode;
} {
  const [addFor, setAddFor] = useState<Dog | null>(null);
  const [addRegistryId, setAddRegistryId] = useState<string | null>(null);
  const [openRequested, setOpenRequested] = useState(false);
  const [editRequested, setEditRequested] = useState<Registration | null>(null);

  // Open what this device has. A registration for the registry opens in Edit, blank or not (Add
  // would insert a second one the database refuses, and Edit shows a number that is already
  // there). With none, Add opens on the trial's registry, but only when the dog's registrations
  // were fully read: a partial read cannot say there is none. Nothing here states sync state.
  const requestNumber = (dog: Dog, registryId: string) => {
    const existing = registryRegistration(dog, registryId);
    if (!existing && dog.registrationsReadComplete === false) {
      notifications.warning(
        `${dog.callName}'s registrations have not fully loaded on this device. Reconnect and try again.`
      );
      return;
    }
    setAddFor(dog);
    if (existing) setEditRequested(existing);
    else {
      setAddRegistryId(registryId);
      setOpenRequested(true);
    }
  };

  // The dog's own Add registration panel, hosted once. Opening is driven by
  // `autoOpenAddDialog`, which fires after the host's per-dog reset effect.
  const dialogs = (
    <DogRegistrationDialogs
      dog={addFor ?? undefined}
      autoOpenAddDialog={openRequested}
      addRegistryId={addRegistryId}
      onAddRequestConsumed={() => setOpenRequested(false)}
      autoOpenEditRegistration={editRequested}
      onEditRequestConsumed={() => setEditRequested(null)}
    />
  );

  return { requestNumber, dialogs };
}
