import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
} from 'react';
import { onlineManager, useQueryClient } from '@tanstack/react-query';
import { DogEditPanel } from '@/components/panels/edit/DogEditPanel';
import { UserEditPanel } from '@/components/panels/edit/UserEditPanel';
import { PanelSaveHandledError } from '@/components/panels/edit/panelSaveErrors';
import { convertDogToDogInput } from '@/components/dogs/DogDetailsMain/utils';
import { buildUserEditSavePayload } from '@/components/users/UserDetails/userEditSavePayload';
import { EditRegistrationPanel } from '@/components/dogs/DogDetails/Registrations/EditRegistrationPanel';
import {
  toDbRegistration,
  useRegistrationFormSaves,
} from '@/components/dogs/DogDetails/Registrations/useRegistrationFormSaves';
import { EDIT_REGISTRATION_ATTR } from '@/components/dogs/registrationAttrs';
import type { RegistrationFormData } from '@/components/dogs/registrationForm';
import type { AddDogSubMode } from '@/components/panels/edit/AddDogPanel/types';
import type { EditableRegistrationRow } from '@/components/panels/edit/DogEditPanel.types';
import { usePanelModeFocus } from '@/components/panels/usePanelModeFocus';
import { useDogRegistrationManagement } from '@/hooks/queries/useRegistrationsDatabase';
import { useDogStoreCompat } from '@/hooks/useDogStoreCompat';
import { useUpdateUserMutation } from '@/hooks/queries/useUsersQuery';
import { notifications } from '@/lib/notifications';
import { queryKeys } from '@/lib/queryClient';
import type { RegistrationsForDog } from '@/services/database/registrations/replicaReads';
import { UserRole } from '@/types/auth-types';
import type { Dog, User } from '@/types/dog-types';
import type { User as PersonRecord } from '@/types/user-types';
import { withSavedRegistration } from './withSavedRegistration';

interface EditFormProps<T> {
  /** The record as the flow holds it: saved already, with its real id. */
  record: T;
  /** The saved result, to replace the flow's copy (same id). Not called on a refused save. */
  onSaved: (saved: T) => void;
  onClose: () => void;
  closeRequestRef: MutableRefObject<(() => void) | null>;
}

/**
 * Quick Create's Edit on a dog already saved (MYK9-1112): the SAME Edit Dog
 * panel the dog page uses, inline in the one slide-out, saving through the same
 * `updateDog` against the dog's own id. Never the create form: the dog stays in
 * the flow's selection through Cancel and through a refused save.
 *
 * A registered name is corrected with the dog page's own Edit Registration form
 * (MYK9-3536), shown in place of Edit Dog, which stays mounted so what was typed
 * there survives. That edit needs a connection, as it does on the dog page.
 */
export const QuickCreateDogEdit: React.FC<
  EditFormProps<Dog> & { onSubModeChange: (subMode: AddDogSubMode) => void }
> = ({ record: dog, onSaved, onClose, closeRequestRef, onSubModeChange }) => {
  const { updateDog } = useDogStoreCompat();
  const queryClient = useQueryClient();
  const { registrations, createRegistration, updateRegistration } = useDogRegistrationManagement(
    dog.id
  );
  const { handleUpdate } = useRegistrationFormSaves({ createRegistration, updateRegistration });
  const [editing, setEditing] = useState<EditableRegistrationRow | null>(null);
  const dogCloseRef = useRef<(() => void) | null>(null);
  const registrationCloseRef = useRef<(() => void) | null>(null);
  const dogFormRef = useRef<HTMLDivElement>(null);
  const registrationFormRef = useRef<HTMLDivElement>(null);
  const lastEditedIdRef = useRef<string | null>(null);

  const openRegistration = useCallback(
    (row: EditableRegistrationRow) => {
      lastEditedIdRef.current = row.id;
      setEditing(row);
      onSubModeChange('registration-edit');
    },
    [onSubModeChange]
  );
  const leaveRegistration = useCallback(() => {
    setEditing(null);
    onSubModeChange('dog');
  }, [onSubModeChange]);

  // The host's Back / Escape / X asks whichever form is showing, so each raises its
  // own discard prompt.
  const inRegistration = editing !== null;
  useEffect(() => {
    closeRequestRef.current = () =>
      (inRegistration ? registrationCloseRef : dogCloseRef).current?.();
    return () => {
      closeRequestRef.current = null;
    };
  }, [closeRequestRef, inRegistration]);

  const returnTarget = useCallback(
    () =>
      dogFormRef.current?.querySelector<HTMLElement>(
        `[${EDIT_REGISTRATION_ATTR}="${lastEditedIdRef.current}"]`
      ) ?? dogFormRef.current,
    []
  );
  usePanelModeFocus<AddDogSubMode>({
    mode: inRegistration ? 'registration-edit' : 'dog',
    home: 'dog',
    formRef: registrationFormRef,
    returnTarget,
  });

  const registrationEditing = useMemo(
    () => ({ rows: registrations ?? [], onEdit: openRegistration }),
    [registrations, openRegistration]
  );

  const saveRegistration = async (data: RegistrationFormData) => {
    await handleUpdate(data);
    // The read refreshes a moment later. Until it does, the row must not offer the old
    // values back: saving them again would undo the correction.
    queryClient.setQueryData<RegistrationsForDog>(
      queryKeys.registrationsByDog(dog.id),
      read =>
        read && {
          ...read,
          rows: read.rows.map(row =>
            row.id === data.id ? ({ ...row, ...toDbRegistration(data) } as typeof row) : row
          ),
        }
    );
    onSaved(withSavedRegistration(dog, data, editing?.organization ?? data.organization));
  };

  const handleSave = async (data: Partial<Dog>) => {
    // The registrations card is read-only, so they are not sent: updateDog would
    // re-sync them against the server, and a dog made seconds ago offline may not
    // have its rows there yet.
    const input = convertDogToDogInput(data, dog);
    delete input.registrations;
    const saved = await updateDog(dog.id, input);
    // updateDog has already told the user why (the dog is not on this device yet).
    if (!saved) throw new PanelSaveHandledError();
    // What the flow holds is the dog as it was plus what the form submitted. `saved` is
    // rebuilt from data already in memory (no owner, no health records, registrations from
    // a cache this dog may not be in yet), so none of it is merged back over the flow's copy.
    const edited = Object.fromEntries(
      Object.entries(data).filter(([, value]) => value !== undefined)
    ) as Partial<Dog>;
    // The form's registrations are the ones it opened with; a name corrected since must stand.
    delete edited.registrations;
    onSaved({ ...dog, ...edited });
  };

  return (
    <>
      <div
        ref={dogFormRef}
        tabIndex={-1}
        hidden={inRegistration}
        inert={inRegistration}
        className="h-full outline-none"
      >
        <DogEditPanel
          open
          onClose={onClose}
          dogId={dog.id}
          dogName={dog.callName || dog.name}
          initialDogData={dog}
          onSave={handleSave}
          variant="inline"
          closeRequestRef={dogCloseRef}
          registrationEditing={registrationEditing}
        />
      </div>
      {editing && (
        <div ref={registrationFormRef} tabIndex={-1} className="h-full outline-none">
          <EditRegistrationPanel
            open
            variant="inline"
            closeRequestRef={registrationCloseRef}
            onClose={leaveRegistration}
            onSave={saveRegistration}
            registration={
              editing as React.ComponentProps<typeof EditRegistrationPanel>['registration']
            }
            dogName={dog.callName}
          />
        </div>
      )}
    </>
  );
};

/**
 * Quick Create's Edit Details on a person already saved (MYK9-1112): the same
 * Edit Person panel the People page uses, saving through the same update against
 * the person's own id. Editing an existing person needs a connection (owner
 * decision D6, MYK9-1090): a person whose create is still queued has no server
 * row to update yet, so the save is refused and the panel stays open.
 */
export const QuickCreatePersonEdit: React.FC<EditFormProps<User>> = ({
  record: exhibitor,
  onSaved,
  onClose,
  closeRequestRef,
}) => {
  const updateUser = useUpdateUserMutation();

  // Stable: the panel resets its form whenever this changes.
  const initialUserData = useMemo<Partial<PersonRecord>>(
    () => ({
      firstName: exhibitor.firstName,
      lastName: exhibitor.lastName,
      email: exhibitor.email,
      phone: exhibitor.phone,
      address: exhibitor.streetAddress ?? '',
      city: exhibitor.city ?? '',
      state: exhibitor.state ?? '',
      zipCode: exhibitor.zipCode ?? '',
      roles: [UserRole.EXHIBITOR],
    }),
    [exhibitor]
  );

  const handleSave = async (data: Partial<PersonRecord>) => {
    // The update is a direct write that React Query PAUSES while offline, and a panel will not
    // close under a save in flight, so without this refusal the secretary is stuck here until
    // the signal returns (D6). MYK9-1090 replaces this with the service's own coded refusal.
    // A page that booted offline leaves onlineManager reporting online, so ask the browser too.
    if (!onlineManager.isOnline() || !navigator.onLine) {
      notifications.warning('Editing a person needs a connection. Reconnect to save changes.');
      throw new PanelSaveHandledError();
    }
    await updateUser.mutateAsync({ id: exhibitor.id, updates: buildUserEditSavePayload(data) });
    const firstName = data.firstName ?? exhibitor.firstName;
    const lastName = data.lastName ?? exhibitor.lastName;
    // An address part the panel left out was not changed (MYK9-3507).
    const street = (data.address ?? exhibitor.streetAddress) || undefined;
    onSaved({
      ...exhibitor,
      firstName,
      lastName,
      // Derived copies the flow reads: the display name (the leave-early prompt) and the
      // `address` alias of `streetAddress`.
      name: `${firstName} ${lastName}`.trim(),
      email: data.email ?? exhibitor.email,
      phone: data.phone ?? exhibitor.phone,
      ...(data.profileImage !== undefined && { profileImage: data.profileImage }),
      streetAddress: street,
      address: street,
      city: (data.city ?? exhibitor.city) || undefined,
      state: (data.state ?? exhibitor.state) || undefined,
      zipCode: (data.zipCode ?? exhibitor.zipCode) || undefined,
    });
  };

  return (
    <UserEditPanel
      open
      onClose={onClose}
      userId={exhibitor.id}
      userName={`${exhibitor.firstName} ${exhibitor.lastName}`}
      initialUserData={initialUserData}
      onSave={handleSave}
      variant="inline"
      closeRequestRef={closeRequestRef}
      hideRoleAssignmentNote
    />
  );
};
