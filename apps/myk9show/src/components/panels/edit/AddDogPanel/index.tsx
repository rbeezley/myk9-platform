import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EditPanelWrapper, type EditPanelSaveContext } from '../EditPanelWrapper';
import { useDogStoreCompat } from '@/hooks/useDogStoreCompat';
import { DogInput } from '@/store/dogStore';
import type { Dog, Registration } from '@/types/dog-types';
import { UserRole } from '@/types/auth-types';
import { logger } from '@/services/LoggingService';
import { notifications } from '@/lib/notifications';
import { friendlySaveMessage } from '@/utils/friendlySaveError';
import { PanelSaveHandledError } from '../panelSaveErrors';
import type { AddDogPanelProps, AddDogSubMode, DogFormData } from './types';
import { createInitialFormData } from './types';
import { addDogSchema, addDogSchemaRequiringRegistration } from './validation';
import { issuesOnTab } from '../useEditPanelSteps';
import { isAdminRole } from '../DogEditPanel.helpers';
import { locateInvalidField, DOG_STEP_TABS, ADD_REGISTRATION_ATTR } from './validationTab';
import { EDIT_REGISTRATION_ATTR } from '@/components/dogs/registrationAttrs';
import { usePanelValidationNavigation } from '../usePanelValidationNavigation';
import type { TabValue } from './types';
import { buildDogSavedToast } from './dogSavedToast';
import { AddDogPanelContent } from './AddDogPanelContent';
import { RegistrationFormInline } from './RegistrationFormInline';
import { usePanelModeFocus } from '../../usePanelModeFocus';
import { SlideOverPanel } from '../../SlideOverPanel';
import { addDogSubModeTitle } from './subModeTitle';
import {
  findLikelyDuplicateDogCandidate,
  type DogIdentityCandidate,
  type DogRegistrationIdentity,
} from '@/utils/dogIdentity';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { uploadDogPhoto } from '@/services/imageUploadService';
import { resolvePhotoChange, warnPhotoNotSaved } from '../formPhoto';
import { isRegistryIdentityTaken } from '@/services/database/registrations';
import { lookupRegistrationIdentity } from './registrationLookup';

export type { AddDogPanelProps } from './types';

/**
 * `inline` renders into a host panel (Quick Create). `panel` is that same body
 * in a slide-out of its own, so the registration form is always a view of one
 * panel, never a second slide-out (MYK9-1116).
 */
export const AddDogPanel: React.FC<AddDogPanelProps> = props =>
  props.variant === 'inline' ? (
    <AddDogPanelSession key={props.open ? 'open' : 'closed'} {...props} />
  ) : (
    <AddDogPanelHost {...props} />
  );

const AddDogPanelHost: React.FC<AddDogPanelProps> = props => {
  const { open, onSubModeChange } = props;
  const [subMode, setSubMode] = useState<AddDogSubMode>('dog');
  const ownCloseRef = useRef<(() => void) | null>(null);
  const requestClose = useCallback(() => ownCloseRef.current?.(), []);
  const handleSubModeChange = useCallback(
    (mode: AddDogSubMode) => {
      setSubMode(mode);
      onSubModeChange?.(mode);
    },
    [onSubModeChange]
  );
  // Each opening is a fresh session on the dog form. Closing keeps the session, title and
  // content as they were until the slide-out has finished leaving, so it does not visibly
  // reset while it animates away; the panel unmounts its content once it has exited.
  const [session, setSession] = useState(0);
  const [contentOpen, setContentOpen] = useState(open);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setSubMode('dog');
      setSession(count => count + 1);
      setContentOpen(true);
    }
  }
  return (
    <SlideOverPanel
      open={open}
      onClose={requestClose}
      title={addDogSubModeTitle(subMode)}
      size="xl"
      onExited={() => setContentOpen(false)}
      {...(subMode !== 'dog' && { showBackButton: true, onBack: requestClose })}
    >
      <AddDogPanelSession
        key={session}
        {...props}
        open={contentOpen}
        variant="inline"
        showPhoto
        closeRequestRef={ownCloseRef}
        onSubModeChange={handleSubModeChange}
      />
    </SlideOverPanel>
  );
};

const AddDogPanelSession: React.FC<AddDogPanelProps> = ({
  open,
  onClose,
  onDogCreated,
  userRole = UserRole.EXHIBITOR,
  currentUserPersonId,
  defaultOwnerId,
  showPhoto = false,
  offlineFirst = false,
  offlineDependsOn,
  onEnterShowWithDog,
  showStartDate,
  createdFromShowId,
  defaultRegistryId,
  closeRequestRef,
  onSubModeChange,
}) => {
  const { addDog, addDogOfflineFirst, dogs, error: saveError } = useDogStoreCompat();
  const isOnline = useIsOnline();
  const [localSaveError, setLocalSaveError] = useState<string | null>(null);
  const [duplicateCandidate, setDuplicateCandidate] = useState<DogIdentityCandidate | null>(null);
  const [allowSeparateDog, setAllowSeparateDog] = useState(false);
  // A dog "Find dog" matched by registration number on the Registration step (MYK9-1162).
  const [registrationMatch, setRegistrationMatch] = useState<Dog | null>(null);
  // Registry and number typed on that step, which the dog form does not hold until it is saved.
  const [identityDraft, setIdentityDraft] = useState(false);
  const [identityDetailsShown, setIdentityDetailsShown] = useState(false);
  // Set when Save was refused because that draft is unsaved; cleared once it is saved or gone.
  const [draftBlocked, setDraftBlocked] = useState(false);
  const handleIdentityDraftChange = useCallback((draft: boolean) => {
    setIdentityDraft(draft);
    if (!draft) setDraftBlocked(false);
  }, []);
  // Retires a lookup the user has since edited past, so a late answer cannot overwrite the
  // newer one's card. Owned here, not in the step, because the card lives in this state.
  const lookupSeqRef = useRef(0);
  // The Registration step's action, for the footer's Next (MYK9-2649).
  const registrationAdvanceRef = useRef<(() => boolean) | null>(null);
  // The latest roster, read after the server answers: it may have loaded while Find dog waited.
  const dogsRef = useRef(dogs);
  useEffect(() => {
    dogsRef.current = dogs;
  }, [dogs]);
  // Lives here (not in the content) so a failed Save can move the user to the
  // tab holding the first invalid field (MYK9-885).
  const { activeTab, setActiveTab, handleValidationFail } = usePanelValidationNavigation<TabValue>(
    'registration',
    locateInvalidField
  );

  // Stable initial data — recalculated when currentUserPersonId changes.
  // INTENT: when the panel opens with a contextual person (e.g. secretary
  // clicking "Add Dog" from a Person profile), pre-fill the owner so they
  // don't have to scroll a global picker. Was previously gated to EXHIBITOR
  // only; that misses the more common secretary-on-behalf-of flow.
  const initialFormData = useMemo<DogFormData>(
    () => ({
      ...createInitialFormData(),
      ownerId: currentUserPersonId || defaultOwnerId || '',
    }),
    [currentUserPersonId, defaultOwnerId]
  );

  // Handle save: map DogFormData -> DogInput and persist
  const dogSchema = isAdminRole(userRole) ? addDogSchema : addDogSchemaRequiringRegistration;

  const handleSave = async (formData: DogFormData, { runSelfNavigation }: EditPanelSaveContext) => {
    setLocalSaveError(null);
    setDuplicateCandidate(null);
    // A registration typed on the first step but not saved there is not in the form yet. Saving
    // now would add the dog without it, so go back and say so instead.
    if (identityDraft) {
      setActiveTab('registration');
      setDraftBlocked(true);
      throw new PanelSaveHandledError();
    }
    if (!allowSeparateDog) {
      const firstRegistration = formData.registrations[0];
      const candidate = findLikelyDuplicateDogCandidate(dogs, {
        ownerId: formData.ownerId,
        callName: formData.callName,
        registeredName: firstRegistration?.registeredName,
        breed: firstRegistration?.breed,
        sex: formData.gender === 'Female' ? 'female' : 'male',
        dateOfBirth: formData.dateOfBirth,
        microchipNumber: formData.microchip,
        registrations: formData.registrations.map(registration => ({
          organization: registration.organization,
          registrationNumber: registration.registrationNumber,
        })),
      });

      if (candidate) {
        setDuplicateCandidate(candidate);
        // The duplicate card in the panel body already explains this; the wrapper
        // keeps the form open without a failure toast (M18).
        throw new PanelSaveHandledError();
      }
    }

    // Uploaded first, so the dog is written once. The path does not depend on the new dog's id.
    const photo = await resolvePhotoChange({
      pending: formData.pendingPhoto,
      upload: file => uploadDogPhoto('new', file),
    });

    const weight = formData.weight ? parseFloat(formData.weight) : undefined;
    const height = formData.height ? parseFloat(formData.height) : undefined;
    const dogInput: DogInput = {
      // Legacy `dogs.name` is still NOT NULL in some deployed schemas. The
      // write mapper deliberately does not persist this field; keep the call
      // name here only so legacy create paths can satisfy that constraint.
      // It is not a registered name — organization-scoped names live on the
      // registration rows below.
      name: formData.callName,
      callName: formData.callName,
      // Keep the legacy NOT NULL column satisfiable, but never read this
      // placeholder as a breed; display and paperwork resolve registrations.
      breed: formData.registrations?.[0]?.breed || formData.unregisteredBreed.trim(),
      birthDate: formData.dateOfBirth,
      sex: formData.gender === 'Female' ? 'female' : 'male',
      color: formData.color,
      weight: typeof weight === 'number' && Number.isFinite(weight) ? weight : undefined,
      height: typeof height === 'number' && Number.isFinite(height) ? height : undefined,
      ownerId: formData.ownerId,
      microchipNumber: formData.microchip || undefined,
      imageUrl: photo.url,
      spayedNeutered: formData.spayedNeutered,
      registrations: formData.registrations?.map(reg => ({
        organization: reg.organization,
        number: reg.registrationNumber,
        registeredName: reg.registeredName,
        registrationDate: reg.registrationDate,
        type: reg.breed,
        status: reg.status || 'Active',
      })),
    };

    let newDog;
    try {
      const creation = { ...(createdFromShowId && { createdFromShowId }) };
      newDog = offlineFirst
        ? await addDogOfflineFirst(dogInput, {
            ...(offlineDependsOn && offlineDependsOn.length > 0 && { dependsOn: offlineDependsOn }),
            ...creation,
          })
        : await addDog(dogInput, creation);
    } catch (error) {
      setLocalSaveError(friendlySaveMessage(error));
      throw error;
    }
    // 4.E: a durable "Dog saved" confirmation. The panel used to just close
    // silently, leaving a novice unsure the save worked. Fire before the
    // parent callback (which may navigate) so the toast survives the route
    // change; sonner keeps it on screen. The optional "Enter a show" action
    // only appears where the caller opts in (standalone Dogs page).
    const savedToast = buildDogSavedToast(formData.callName, newDog, onEnterShowWithDog);
    notifications.success(savedToast.message, savedToast.options);
    if (photo.failed) warnPhotoNotSaved('dog');
    // Once the dog is persisted, a failure in the parent callback must not
    // bubble up as a save error — the dog already exists in the DB.
    try {
      // The parent routes to the new dog. Suppress the route guard for exactly
      // that call: the form is still dirty, but the work is saved (MYK9-165).
      runSelfNavigation(() => onDogCreated(newDog));
    } catch (err) {
      logger.error(
        'onDogCreated callback threw after successful dog create',
        'dogs',
        undefined,
        err instanceof Error ? err : new Error(String(err))
      );
      notifications.warning(
        'Dog saved, but a post-save step failed. Refresh to see the latest list.'
      );
    }
  };

  const handleFindDog = async (identity: DogRegistrationIdentity) => {
    const seq = ++lookupSeqRef.current;
    const result = await lookupRegistrationIdentity(
      () => dogsRef.current,
      identity,
      ({ organization, registrationNumber }) =>
        isRegistryIdentityTaken(organization, registrationNumber)
    );
    if (seq === lookupSeqRef.current) {
      setRegistrationMatch(result.kind === 'existing' ? result.dog : null);
    }
    return result;
  };

  const handleUseExistingDog = (dog: Dog) => {
    notifications.success(`${dog.callName || dog.name} selected`, {
      description: 'Add the new registry number from the dog profile if needed.',
    });
    try {
      onDogCreated(dog, { existing: true });
      onClose();
    } catch (err) {
      logger.error(
        'onDogCreated callback threw after selecting an existing dog',
        'dogs',
        undefined,
        err instanceof Error ? err : new Error(String(err))
      );
      notifications.warning('Existing dog selected, but a post-select step failed.');
    }
  };

  // --- The registration form is a sub-mode of this panel's host (MYK9-1081,
  // MYK9-1116), shown in place of the dog form. The dog form stays mounted
  // (hidden and inert) so its values and active tab survive the round trip.
  const [registration, setRegistration] = useState<{ editing?: Registration } | null>(null);
  const subMode: AddDogSubMode = !registration
    ? 'dog'
    : registration.editing
      ? 'registration-edit'
      : 'registration-add';
  const saveRegistrationRef = useRef<((registration: Registration) => void) | null>(null);
  const dogCloseRef = useRef<(() => void) | null>(null);
  const dogFormRef = useRef<HTMLDivElement>(null);
  const registrationFormRef = useRef<HTMLDivElement>(null);
  const lastEditedIdRef = useRef<string | null>(null);

  const openRegistration = useCallback(
    (editing: Registration | undefined) => {
      lastEditedIdRef.current = editing?.id ?? null;
      setRegistration(editing ? { editing } : {});
      onSubModeChange?.(editing ? 'registration-edit' : 'registration-add');
    },
    [onSubModeChange]
  );
  const leaveRegistration = useCallback(() => {
    setRegistration(null);
    onSubModeChange?.('dog');
  }, [onSubModeChange]);

  // The host's Back / Escape / X: leave the sub-mode, else the dog form's own
  // close request (the discard prompt when dirty).
  const inSubMode = registration !== null;
  useEffect(() => {
    if (!closeRequestRef) return;
    closeRequestRef.current = () => (inSubMode ? leaveRegistration() : dogCloseRef.current?.());
    return () => {
      closeRequestRef.current = null;
    };
  }, [closeRequestRef, inSubMode, leaveRegistration]);

  const registrationReturnTarget = useCallback((left: AddDogSubMode) => {
    const dogForm = dogFormRef.current;
    const editedId = lastEditedIdRef.current;
    const target =
      left === 'registration-edit' && editedId
        ? dogForm?.querySelector<HTMLElement>(
            `[${EDIT_REGISTRATION_ATTR}="${CSS.escape(editedId)}"]`
          )
        : dogForm?.querySelector<HTMLElement>(`[${ADD_REGISTRATION_ATTR}]`);
    // The opener always exists: Add New Registration shows while the dog has a registration,
    // and an Edit sub-mode only opens from a row that is still there.
    return target ?? dogForm;
  }, []);
  usePanelModeFocus({
    mode: subMode,
    home: 'dog',
    formRef: registrationFormRef,
    returnTarget: registrationReturnTarget,
  });

  const dogForm = (
    <EditPanelWrapper<DogFormData>
      open={open}
      onClose={onClose}
      title="Add Dog"
      initialData={initialFormData}
      schema={dogSchema}
      onSave={handleSave}
      forceHasChanges
      hasUntrackedInput={identityDraft}
      size="xl"
      saveLabel="Add Dog"
      enableAutoSave={false}
      showUnsavedWarning={true}
      variant="inline"
      closeRequestRef={dogCloseRef}
      onValidationFail={handleValidationFail}
      steps={{
        mode: 'create',
        tabs: DOG_STEP_TABS,
        activeTab,
        onTabChange: tab => setActiveTab(tab as TabValue),
        locate: locateInvalidField,
        interceptNext: tab => tab === 'registration' && !!registrationAdvanceRef.current?.(),
        // One filled button per stage (MYK9-2993): the step's own Find dog until the rest of the
        // registration shows, then Next, which saves it (MYK9-3823). Essential waits on its fields.
        nextIsPrimary: (tab, data) => {
          const form = data as DogFormData;
          if (tab === 'registration') {
            return !registrationMatch && (identityDetailsShown || form.registrations.length > 0);
          }
          // The same gate Next uses, so a refusal the schema will make never leaves it filled.
          return issuesOnTab(dogSchema, form, tab, locateInvalidField).length === 0;
        },
      }}
    >
      <AddDogPanelContent
        open={open}
        activeTab={activeTab}
        onActiveTabChange={setActiveTab}
        userRole={userRole}
        showStartDate={showStartDate}
        defaultRegistryId={defaultRegistryId}
        currentUserPersonId={currentUserPersonId}
        defaultOwnerId={defaultOwnerId}
        saveError={localSaveError ?? saveError}
        offlineIdentityNote={offlineFirst && !isOnline}
        duplicateCandidate={duplicateCandidate}
        registrationMatch={registrationMatch}
        onFindDog={handleFindDog}
        onIdentityEdited={() => {
          lookupSeqRef.current += 1;
          setRegistrationMatch(null);
        }}
        onIdentityDraftChange={handleIdentityDraftChange}
        onIdentityDetailsShownChange={setIdentityDetailsShown}
        draftBlocked={draftBlocked}
        advanceRef={registrationAdvanceRef}
        onUseExistingDog={handleUseExistingDog}
        onCreateSeparateDog={() => {
          setAllowSeparateDog(true);
          setDuplicateCandidate(null);
        }}
        onOpenRegistration={openRegistration}
        saveRegistrationRef={saveRegistrationRef}
        showPhoto={showPhoto}
        createdFromShowId={createdFromShowId}
      />
    </EditPanelWrapper>
  );

  return (
    <>
      <div
        ref={dogFormRef}
        tabIndex={-1}
        hidden={inSubMode}
        inert={inSubMode}
        className="h-full outline-none"
      >
        {dogForm}
      </div>
      {registration && (
        <div ref={registrationFormRef} tabIndex={-1} className="h-full outline-none">
          <RegistrationFormInline
            key={registration.editing?.id ?? 'new-registration'}
            initialData={registration.editing}
            defaultRegistryId={defaultRegistryId}
            onSave={reg => saveRegistrationRef.current?.(reg)}
            onDone={leaveRegistration}
          />
        </div>
      )}
    </>
  );
};
