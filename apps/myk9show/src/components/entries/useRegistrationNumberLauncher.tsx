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

  // A registration that exists with a blank number is completed by editing it; Add would insert
  // a second one for the registry, which the database refuses. One that already has a number is
  // a number saved on this device that the held flag has not caught up with (offline): say so
  // rather than queue a duplicate insert.
  const requestNumber = (dog: Dog, registryId: string) => {
    const existing = registryRegistration(dog, registryId);
    if (existing && toDogRegistrationLike(existing).registration_number?.trim()) {
      notifications.info(
        `${dog.callName} already has a ${registryId} number saved. The hold clears once it is sent.`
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
