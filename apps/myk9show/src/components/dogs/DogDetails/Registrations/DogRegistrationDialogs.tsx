/**
 * The dog's registration Add / Edit / Delete panels, plus the mutations behind
 * them, mounted ONCE per Dog Details page.
 *
 * They used to live inside RegistrationsSection, which made the list a
 * prerequisite for the panels: the rail's "Add registration" only worked while
 * an Overview copy of the list was mounted, and keeping that copy mounted-but-
 * hidden is what MYK9-518's first eight review rounds were all about. Hosting
 * the panels here lets the list be an ordinary list, shown only where it is
 * wanted (the secretary view, and the exhibitor's Manage registrations panel).
 *
 * Opening is driven by `registrationsStore`, so any surface can raise a panel
 * without owning one.
 */
import { useEffect, useRef } from 'react';
import { toast } from 'sonner';
import type { Dog, Registration } from '@/types/dog-types';
import AddRegistrationPanel from './AddRegistrationPanel';
import EditRegistrationPanel from './EditRegistrationPanel';
import ConfirmDeleteRegistrationDialog from './ConfirmDeleteRegistrationDialog';
import { useDogRegistrationManagement } from '@/hooks/queries/useRegistrationsDatabase';
import { useRegistrationsStore } from '@/store/registrationsStore';
import { dogSaveMessage } from '@/hooks/translateDogDbError';
import { useRegistrationFormSaves } from './useRegistrationFormSaves';
import { notifications } from '@/lib/notifications';
import {
  deletedMessage,
  deviceIsOffline,
  offlineAwareMessage,
} from '@/components/panels/edit/panelSaveErrors';

interface DogRegistrationDialogsProps {
  dog?: Dog | undefined;
  /** One-shot request from the rail button or the `?addRegistration=true` link. */
  autoOpenAddDialog?: boolean;
  onAddRequestConsumed?: (() => void) | undefined;
  /**
   * One-shot request to open Edit on this registration (MYK9-1162: a dog whose
   * registration for the trial's registry exists with a blank number is fixed
   * by editing it; Add would insert a duplicate the database refuses).
   */
  autoOpenEditRegistration?: Registration | null | undefined;
  onEditRequestConsumed?: (() => void) | undefined;
  /**
   * The Manage registrations panel is open. Add and Edit are then a mode INSIDE
   * it (MYK9-1089), so this host stands down rather than stack a second
   * slide-out. Delete stays here: a destructive confirm is a dialog by design.
   */
  managePanelOpen?: boolean;
  /** Starts the Add form on this registry (the held entry's trial). */
  addRegistryId?: string | null | undefined;
}

export default function DogRegistrationDialogs({
  dog,
  autoOpenAddDialog = false,
  onAddRequestConsumed,
  autoOpenEditRegistration = null,
  onEditRequestConsumed,
  managePanelOpen = false,
  addRegistryId,
}: DogRegistrationDialogsProps) {
  const { createRegistration, updateRegistration, deleteRegistration } =
    useDogRegistrationManagement(dog?.id || '');
  const { handleAdd, handleUpdate } = useRegistrationFormSaves({
    createRegistration,
    updateRegistration,
  });

  const isAddOpen = useRegistrationsStore(state => state.isAddRegistrationDialogOpen);
  const setIsAddOpen = useRegistrationsStore(state => state.setIsAddRegistrationDialogOpen);
  const isEditOpen = useRegistrationsStore(state => state.isEditRegistrationDialogOpen);
  const setIsEditOpen = useRegistrationsStore(state => state.setIsEditRegistrationDialogOpen);
  const isDeleteOpen = useRegistrationsStore(state => state.isDeleteRegistrationDialogOpen);
  const setIsDeleteOpen = useRegistrationsStore(state => state.setIsDeleteRegistrationDialogOpen);
  const selectedRegistration = useRegistrationsStore(state => state.selectedRegistration);
  const setSelectedRegistration = useRegistrationsStore(state => state.setSelectedRegistration);

  // Latched, because `onAddRequestConsumed` is an inline closure at the call
  // site: without this the effect re-runs on every parent render and re-asserts
  // the open flag, so a caller that omits the reset callback gets a panel that
  // cannot be closed.
  const handledAddRequest = useRef(false);
  useEffect(() => {
    if (!autoOpenAddDialog) {
      handledAddRequest.current = false;
      return;
    }
    if (handledAddRequest.current) return;
    handledAddRequest.current = true;
    setIsAddOpen(true);
    onAddRequestConsumed?.();
  }, [autoOpenAddDialog, onAddRequestConsumed, setIsAddOpen]);

  // The Edit twin of the latched Add request above.
  const handledEditRequest = useRef(false);
  useEffect(() => {
    if (!autoOpenEditRegistration) {
      handledEditRequest.current = false;
      return;
    }
    if (handledEditRequest.current) return;
    handledEditRequest.current = true;
    setSelectedRegistration(autoOpenEditRegistration);
    setIsEditOpen(true);
    onEditRequestConsumed?.();
  }, [autoOpenEditRegistration, onEditRequestConsumed, setIsEditOpen, setSelectedRegistration]);

  // registrationsStore is module-global and this host is mounted on every dog
  // page. Without this, Back-ing out of an open Edit on dog A and opening dog B
  // re-opens that panel holding A's registration under B's name — and saving
  // writes to A's row. Clear the panel state whenever the dog changes or the
  // page unmounts.
  const dogId = dog?.id;
  useEffect(() => {
    return () => {
      setIsAddOpen(false);
      setIsEditOpen(false);
      setIsDeleteOpen(false);
      setSelectedRegistration(null);
    };
  }, [dogId, setIsAddOpen, setIsEditOpen, setIsDeleteOpen, setSelectedRegistration]);

  // The delete confirmation is a plain dialog with no error surface of its own,
  // so its failures need a toast.
  const reportSaveError = (error: unknown) => toast.error(dogSaveMessage(error));

  const handleDelete = () => {
    // Same onError as add and update: the optimistic update targets a different
    // query key, so a rejected delete leaves the row on screen and would
    // otherwise say nothing at all.
    // Offline the delete is queued on this device, so say so, as an offline Add
    // does (MYK9-1143). Online stays quiet: the row simply goes.
    if (selectedRegistration?.id) {
      deleteRegistration(selectedRegistration.id, {
        onError: reportSaveError,
        onSuccess: () => {
          if (deviceIsOffline()) {
            notifications.success(offlineAwareMessage(deletedMessage(undefined, 'Registration')));
          }
        },
      });
    }
    setIsDeleteOpen(false);
    setSelectedRegistration(null);
  };

  return (
    <>
      <AddRegistrationPanel
        open={isAddOpen && !managePanelOpen}
        onClose={() => setIsAddOpen(false)}
        onSave={handleAdd}
        dogName={dog?.callName}
        defaultRegistryId={addRegistryId}
      />
      <EditRegistrationPanel
        open={isEditOpen && !managePanelOpen}
        onClose={() => {
          setIsEditOpen(false);
          setSelectedRegistration(null);
        }}
        onSave={handleUpdate}
        registration={selectedRegistration}
        dogName={dog?.callName}
      />
      <ConfirmDeleteRegistrationDialog
        open={isDeleteOpen}
        onClose={() => {
          setIsDeleteOpen(false);
          setSelectedRegistration(null);
        }}
        onDelete={handleDelete}
        registration={selectedRegistration}
      />
    </>
  );
}
