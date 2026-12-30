import React, { useEffect, useState, type MutableRefObject } from 'react';
import { useEditPanel } from '../useEditPanel';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { AlertCircle } from 'lucide-react';
import PhotoDialog from '@/components/common/PhotoDialog';
import type { Dog, Registration } from '@/types/dog-types';
import { UserRole } from '@/types/auth-types';
import { cn } from '@/lib/utils';
import type { DogFormData, TabValue } from './types';
import { createInitialFormData } from './types';
import { isTabValid } from './validation';
import { locateInvalidField } from './validationTab';
import { useAddDogForm } from './useAddDogForm';
import { TabNavigation } from './TabNavigation';
import { BasicInfoTab } from './BasicInfoTab';
import { RegistrationTab } from './RegistrationTab';
import { AdditionalInfoTab } from './AdditionalInfoTab';
import type { DogIdentityCandidate, DogRegistrationIdentity } from '@/utils/dogIdentity';
import { isAdminRole } from '../DogEditPanel.helpers';
import { DuplicateDogAlert } from './DuplicateDogAlert';
import { NoRegistrationNumberHelp } from '@/components/dogs/NoRegistrationNumberHelp';
import type { RegistrationLookupResult } from './registrationLookup';

/** Inner component rendered within EditPanelWrapper so it can access useEditPanel context */
interface AddDogPanelContentProps {
  open: boolean;
  activeTab: TabValue;
  onActiveTabChange: (tab: TabValue) => void;
  userRole: UserRole;
  currentUserPersonId?: string | undefined;
  /** The owner the form starts with when there is no contextual person (MYK9-2647). */
  defaultOwnerId?: string | undefined;
  showStartDate?: string | undefined;
  defaultRegistryId?: string | null | undefined;
  saveError: string | null;
  /** Saving to this device with no internet: the registration number cannot be checked yet. */
  offlineIdentityNote?: boolean;
  duplicateCandidate: DogIdentityCandidate | null;
  /** A dog the Registration step's "Find dog" matched by number (MYK9-1162). */
  registrationMatch: Dog | null;
  onFindDog: (identity: DogRegistrationIdentity) => Promise<RegistrationLookupResult>;
  /** The identity being typed changed, so a "found" card for the old one is stale. */
  onIdentityEdited: () => void;
  onIdentityDraftChange: (draft: boolean) => void;
  onIdentityDetailsShownChange: (shown: boolean) => void;
  /** Next was refused because a registration is typed but not saved. */
  draftBlocked: boolean;
  /** The footer's Next runs the Registration step's action through this (MYK9-2649). */
  advanceRef?: MutableRefObject<(() => boolean) | null> | undefined;
  onUseExistingDog: (dog: Dog) => void;
  onCreateSeparateDog: () => void;
  /**
   * Inline Add Dog (MYK9-1081): set both. The session renders the registration
   * form in place of this one, so Add / Edit hand off to `onOpenRegistration`,
   * and its save comes back through `saveRegistrationRef` because the form
   * state lives in this context. Inline also drops the photo dialog (D4).
   */
  onOpenRegistration?: ((registration: Registration | undefined) => void) | undefined;
  saveRegistrationRef?: MutableRefObject<((registration: Registration) => void) | null> | undefined;
  /** Keeps the photo control inline (MYK9-1116); defaults to off inline, on otherwise. */
  showPhoto?: boolean | undefined;
  /** The show being entered, when Add Dog opens from its wizard (MYK9-1059). */
  createdFromShowId?: string | undefined;
}

export const AddDogPanelContent: React.FC<AddDogPanelContentProps> = ({
  open,
  activeTab,
  onActiveTabChange,
  userRole,
  currentUserPersonId,
  defaultOwnerId,
  showStartDate,
  defaultRegistryId,
  saveError,
  offlineIdentityNote = false,
  duplicateCandidate,
  registrationMatch,
  onFindDog,
  onIdentityEdited,
  onIdentityDraftChange,
  onIdentityDetailsShownChange,
  draftBlocked,
  advanceRef,
  onUseExistingDog,
  onCreateSeparateDog,
  onOpenRegistration,
  saveRegistrationRef,
  showPhoto = !onOpenRegistration,
  createdFromShowId,
}) => {
  const { form, runSelfNavigation, requestTab } = useEditPanel<DogFormData>();
  const inline = !!onOpenRegistration;

  // The hook needs form to manage registrations/photos via context
  const uiState = useAddDogForm({ open, form, onOpenRegistration });

  const {
    // Photo state
    isPhotoDialogOpen,
    photoPreview,
    isPhotoDragging,
    setIsPhotoDragging,
    // Handlers
    handleSaveRegistration,
    handleRemoveRegistration,
    handlePhotoDialogOpen,
    handlePhotoDrop,
    handlePhotoFileInput,
    handlePhotoSave,
    openAddRegistration,
    openEditRegistration,
  } = uiState;

  // Inline, the registration form saves through the session; hand it this
  // render's handler, which closes over the current form state.
  useEffect(() => {
    if (!saveRegistrationRef) return;
    saveRegistrationRef.current = handleSaveRegistration;
    return () => {
      saveRegistrationRef.current = null;
    };
  }, [saveRegistrationRef, handleSaveRegistration]);

  // Sync ownerId when currentUserPersonId resolves asynchronously
  const ownerIdValue = form?.data.ownerId;
  const setFormValue = form?.setValue;
  useEffect(() => {
    if (currentUserPersonId && setFormValue && !ownerIdValue) {
      setFormValue('ownerId', currentUserPersonId);
    }
  }, [currentUserPersonId, setFormValue, ownerIdValue]);

  // Reset form when panel re-opens
  const [prevOpen, setPrevOpen] = React.useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open && form) {
      form.reset({
        ...createInitialFormData(),
        ownerId: currentUserPersonId || defaultOwnerId || '',
      });
    }
  }

  // Leaving the Registration step unmounts the control that had focus; hand it to Call Name
  // once Essential has mounted, so keyboard and screen-reader users land on the next field.
  const focusCallNameRef = React.useRef(false);
  useEffect(() => {
    if (activeTab !== 'basic' || !focusCallNameRef.current) return;
    focusCallNameRef.current = false;
    document.getElementById('callName')?.focus();
  }, [activeTab, form]);
  const goToEssential = () => {
    focusCallNameRef.current = true;
    onActiveTabChange('basic');
  };

  const [pickedOrganization, setPickedOrganization] = useState('');

  if (!form) return null;

  const formData = form.data;

  // Tab validity for navigation indicators. The Optional tab has no required
  // fields, so it carries no completion indicator (4.E).
  const isBasicValid = isTabValid('basic', formData);
  // Red only for a real, visible error: the form shows errors once a field is touched or a Next
  // or Save was refused (MYK9-2993).
  const basicHasError = Object.keys(form.errors).some(
    field => locateInvalidField(field)?.tab === 'basic'
  );
  const hasRegistrations = formData.registrations.length > 0;
  const isRegistrationValid = isTabValid('registration', formData);

  return (
    <>
      {/* Inline, the host's panel body has no padding of its own (EditPanelInlineShell). */}
      <div className={cn('space-y-8', inline && 'p-6')}>
        {/* Error Display */}
        {saveError && (
          <Alert className="border-destructive/30 bg-destructive/10 ">
            <AlertCircle className="h-4 w-4 text-destructive " />
            <AlertDescription className="text-destructive ">{saveError}</AlertDescription>
          </Alert>
        )}

        {offlineIdentityNote && (
          <Alert data-testid="offline-registration-note">
            <AlertDescription>
              No internet. This dog will be saved on this laptop. Its registration number is checked
              when the laptop reconnects. If another dog already has that number, the entry may be
              matched to that dog automatically, so check the number before you save.
            </AlertDescription>
          </Alert>
        )}

        {registrationMatch && (
          <DuplicateDogAlert
            dog={registrationMatch}
            reason="already saved with this registration number"
            onUseExistingDog={() => runSelfNavigation(() => onUseExistingDog(registrationMatch))}
            onNotMyDog={() => {
              onIdentityEdited();
              onActiveTabChange('registration');
              // The Registration step is kept mounted but hidden on other tabs; focus once shown.
              requestAnimationFrame(() => document.getElementById('registrationNumber')?.focus());
            }}
          />
        )}

        {duplicateCandidate && (
          <DuplicateDogAlert
            dog={duplicateCandidate.dog}
            reason="already saved for this owner"
            onUseExistingDog={() =>
              runSelfNavigation(() => onUseExistingDog(duplicateCandidate.dog))
            }
            onCreateSeparateDog={onCreateSeparateDog}
          />
        )}

        {/* Tabbed Content */}
        <Tabs
          value={activeTab}
          onValueChange={value =>
            requestTab ? requestTab(value) : onActiveTabChange(value as TabValue)
          }
        >
          <TabNavigation
            isBasicValid={isBasicValid}
            basicHasError={basicHasError}
            hasRegistrations={hasRegistrations}
            isRegistrationValid={isRegistrationValid}
            compact={inline}
          />

          {/* keepMounted: a registration typed here but not yet saved survives a move to another
              step, including the gate's redirect when an earlier step is invalid (MYK9-1162). */}
          <TabsContent value="registration" keepMounted className="space-y-8 mt-8">
            <RegistrationTab
              onRemoveRegistration={handleRemoveRegistration}
              onEditRegistration={openEditRegistration}
              onAddRegistration={openAddRegistration}
              onFindDog={onFindDog}
              onIdentityEdited={onIdentityEdited}
              matchShown={registrationMatch !== null}
              onIdentityDraftChange={onIdentityDraftChange}
              onIdentityDetailsShownChange={onIdentityDetailsShownChange}
              draftBlocked={draftBlocked}
              onOrganizationChange={setPickedOrganization}
              onSaveRegistration={handleSaveRegistration}
              onRegistrationSaved={goToEssential}
              onSkip={isAdminRole(userRole) ? goToEssential : undefined}
              defaultRegistryId={defaultRegistryId}
              advanceRef={advanceRef}
              flat={inline}
            />
            {/* MYK9-1963: the rule is deliberate (MYK9-1162), so the way on is said
                where she is stopped. Staff skip the step and never meet the rule. */}
            {!isAdminRole(userRole) && !hasRegistrations && (
              <NoRegistrationNumberHelp
                showId={createdFromShowId}
                registry={defaultRegistryId || pickedOrganization}
                opensInNewTab
                className="text-sm text-muted-foreground"
              />
            )}
          </TabsContent>

          <TabsContent
            value="basic"
            className="space-y-8 mt-8 animate-in slide-in-from-bottom-2 duration-500 ease-apple"
          >
            <BasicInfoTab
              userRole={userRole}
              currentUserPersonId={currentUserPersonId}
              referenceDate={showStartDate}
              onPhotoOpen={() => handlePhotoDialogOpen(true)}
              showPhoto={showPhoto}
              flat={inline}
            />
          </TabsContent>

          <TabsContent value="optional" className="space-y-8 mt-8">
            <AdditionalInfoTab flat={inline} />
          </TabsContent>
        </Tabs>
      </div>

      {/* Photo Dialog. Off in Quick Create (MYK9-1081, D4): a dialog over its host
          panel for a routine step; the photo can be added later from the profile. */}
      {showPhoto && (
        <PhotoDialog
          open={isPhotoDialogOpen}
          onOpenChange={handlePhotoDialogOpen}
          previewImage={photoPreview}
          currentPhoto={formData.pendingPhoto?.previewUrl || ''}
          isDragging={isPhotoDragging}
          onDrop={handlePhotoDrop}
          onDragOver={e => {
            e.preventDefault();
            setIsPhotoDragging(true);
          }}
          onDragLeave={e => {
            e.preventDefault();
            setIsPhotoDragging(false);
          }}
          onFileInput={handlePhotoFileInput}
          onCancel={() => handlePhotoDialogOpen(false)}
          onSave={handlePhotoSave}
          title="Add Dog Photo"
          previewAlt="Dog photo preview"
        />
      )}
    </>
  );
};
