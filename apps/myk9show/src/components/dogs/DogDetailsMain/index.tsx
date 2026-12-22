import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { useQuery } from '@tanstack/react-query';
import { useUserStore } from '@/store/userStore';
import { useAuthContext, getPrimaryRole } from '@/hooks/useAuthContext';
import { useCanDeleteDog } from '@/hooks/useRoleBasedData';
import { useCanEditDog } from '@/hooks/queries/useCanEditDog';
import { UserRole } from '@/types/auth-types';
import { deriveDogPageGates, type DogPageGates } from './dogViewerAccess';
import { useDogViewerRelationship, useViewerPersonId } from './useDogViewerRelationship';
import { DogPageSkeleton } from './Skeletons';
import { PageShell } from '@/components/common/PageShell';
import { CloseDetailLink } from '@/components/layout/CloseDetailLink';
import { dogFiltersQuery } from '@/components/dogs/browse/dogBrowseFilters';
import { useEmbeddedDetail } from '@/components/layout/embeddedDetail';
import { isListNavigation } from '@/components/layout/listNavigation';
import { PageHeader } from '@/components/common/PageHeader';
import { toPageHeaderCrumbs } from '@/components/common/pageHeaderCrumbs';
import { useBreadcrumb } from '@/hooks/useBreadcrumb';
import './dogPage.css';
import { withEntryDogContext } from '@/features/registration/entryDogContext';
import { getDogDisplayName, type Dog, type DogStatus, type Owner } from '@/types/dog-types';
import { useRailRegistrationsQuery } from '@/hooks/queries/useRegistrationsDatabase';
import { supabase } from '@/services/database/supabaseClient';
import { logger } from '@/services/LoggingService';
import '@/styles/myk9-show-details.css';

import DogHero from './DogHero';
import DogCareer from './DogCareer';
import DogIdentityRail from './DogIdentityRail';
import DogDetailsTabs from './DogDetailsTabs';
import DogDialogs from './DogDialogs';
import DogStatusDialog from '@/components/dogs/DogStatusDialog';
import { saveDogPhoto, validateImageFile } from './utils';
import { useRouteEntryFocus } from './useRouteEntryFocus';
import { usePageEditAction } from '@/features/actions/pageEditTarget';
import DogRegistrationDialogs from '@/components/dogs/DogDetails/Registrations/DogRegistrationDialogs';
import ManageRegistrationsPanel from '@/components/dogs/DogDetails/Registrations/ManageRegistrationsPanel';
import type { DogDetailsMainProps } from './types';

/**
 * The whole page is gated on the viewer's relationship to the dog. While that is
 * `pending` (roles or person identity still loading) neither layout renders and
 * none of the page's effects run: DogDetailsLoaded mounts only once it is known,
 * so no effect can strip a deep link or settle focus on a guess.
 */
const DogDetailsMain: React.FC<DogDetailsMainProps> = props => {
  const relationship = useDogViewerRelationship(props.dog);
  const { hasRole } = useAuthContext();
  const gates = deriveDogPageGates(relationship, hasRole);
  if (!gates) {
    return (
      <PageShell>
        <DogPageSkeleton />
      </PageShell>
    );
  }
  return <DogDetailsLoaded {...props} gates={gates} />;
};

const DogDetailsLoaded: React.FC<DogDetailsMainProps & { gates: DogPageGates }> = ({
  gates,
  dog,
  fromPerson,
  onDeleteStart,
  onDeleted,
  onDeleteFailed,
  onUpdate,
}) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const people = useUserStore(state => state.people);
  const { getUserRoles, hasRole } = useAuthContext();
  const userRole = getPrimaryRole(getUserRoles());
  // MYK9-912 / MYK9-935: narrow surface and registration rights come from the one
  // resolved relationship (dogViewerAccess), never from role or ownership checks here.
  const isSecretary = gates.narrowSurface;
  // Not a co-owner: entry reads and My Shows cover only the owner and the handler.
  const viewerPersonId = useViewerPersonId();
  const isPrimaryOwner = !!viewerPersonId && dog.ownerId === viewerPersonId;
  // A site admin reads every entry, co-owner or not.
  const isCoOwner =
    !hasRole(UserRole.SITE_ADMIN) &&
    !isPrimaryOwner &&
    !!viewerPersonId &&
    dog.coOwnerId === viewerPersonId;
  // Same check as the /people/:id route guard, so the owner is a link only for someone who can open it.
  const canOpenOwnerRecord = hasRole(UserRole.SECRETARY) || hasRole(UserRole.SITE_ADMIN);
  // Mirror the soft_delete_dog RPC gate so the Delete action is hidden (not
  // failed) when the user can't delete. The admin override lives in the shared
  // delete dialog.
  const canDeleteDog = useCanDeleteDog(dog.id);
  // The server's dogs_update rule, asked before offering Edit, Change Photo or Change
  // status, so a viewer who may only READ this dog (any secretary, MYK9-854) is never
  // handed a save the server refuses. Owners and site admins are decided locally.
  const canEditDog = useCanEditDog(dog.id, gates.viewerOwnsDog || hasRole(UserRole.SITE_ADMIN));
  // MYK9-1155: a secretary may ADD a registry the dog lacks (the server's INSERT policy admits
  // her, for a mail-in first entry), but changing or deleting one follows the dog's own rule.
  const canAddRegistration = gates.canManageRegistrations;
  const canManageRegistrations = canAddRegistration && canEditDog;

  // Route-entry focus/scroll (task 3.8, design.md Decision 10): a dog-card
  // click or a Career/Records deep link lands on the main heading; browser
  // Back/Forward is left untouched. See useRouteEntryFocus for the guard.
  const headingRef = useRef<HTMLHeadingElement>(null);
  const embedded = useEmbeddedDetail();
  // Stepping through a list beside the dog keeps focus on the list row; any other arrival (a link
  // from a person, the command palette, a new dog) still lands on the heading.
  const fromList = isListNavigation(useLocation().state);
  useRouteEntryFocus(headingRef, dog.id, !(embedded && fromList));

  const [addRegistrationDogId, setAddRegistrationDogId] = useState<string | null>(null);
  const [isManageRegistrationsOpen, setIsManageRegistrationsOpen] = useState(false);

  // DogDetailPage carries no key={id}, so Back/Forward between two dogs reuses
  // this component. Without this the panel stays open over a dog the user never
  // opened it for — the same leak the store-backed panels are reset for.
  useEffect(() => {
    setIsManageRegistrationsOpen(false);
  }, [dog.id]);

  // The rail's "Add registration" is the ordinary path into the add panel; the
  // Manage panel carries its own Add for when the rail is behind its backdrop.
  // It does NOT navigate: the panel is hosted by the page, so opening it from
  // Career or Records no longer needs Overview, and rewriting section/view
  // behind the modal would strand the user somewhere else on close.
  const openAddRegistration = () => setAddRegistrationDogId(dog.id);

  // Consume `?addRegistration=true` and strip it so a refresh or Back does not
  // re-raise the panel. Only that param: the panel is page-hosted, so whatever
  // section the link pointed at stays selected underneath it.
  useEffect(() => {
    if (searchParams.get('addRegistration') !== 'true') return;
    // The server refuses registration writes to this viewer: drop the param, raise nothing.
    const next = new URLSearchParams(searchParams);
    next.delete('addRegistration');
    if (canAddRegistration) setAddRegistrationDogId(dog.id);
    setSearchParams(next, { replace: true });
  }, [dog.id, searchParams, setSearchParams, canAddRegistration]);

  // Owner — try store first, fall back to Supabase query
  const storeOwner: Owner | null = React.useMemo(() => {
    const person = people.find(p => p.id === dog.ownerId);
    return person
      ? {
          id: person.id,
          name: `${person.firstName} ${person.lastName}`,
          email: person.email,
          phone: person.phone,
          profileImage: person.profileImage,
        }
      : null;
  }, [people, dog.ownerId]);

  const ownerQueryEnabled = !!dog.ownerId && storeOwner === null;
  const { data: fetchedOwner, isError: ownerFetchErrored } = useQuery({
    queryKey: ['person', dog.ownerId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('people')
        .select('id, first_name, last_name, email, phone')
        .eq('id', dog.ownerId)
        .single();
      if (error) throw error;
      return data;
    },
    enabled: ownerQueryEnabled,
  });

  const owner: Owner = React.useMemo(() => {
    if (storeOwner) return storeOwner;
    if (fetchedOwner) {
      return {
        id: fetchedOwner.id,
        name: `${fetchedOwner.first_name} ${fetchedOwner.last_name}`,
        email: fetchedOwner.email ?? undefined,
        phone: fetchedOwner.phone ?? undefined,
      };
    }
    // Distinguish in-flight fetch from genuine no-owner. Without this the
    // card flashes "Unknown Owner" while the people-table query is pending,
    // which misleads users into thinking the dog has no owner on file.
    if (ownerQueryEnabled && !ownerFetchErrored) {
      return { id: 'loading', name: 'Loading…', email: '', phone: '' };
    }
    return { id: 'unknown', name: 'Unknown Owner', email: 'N/A', phone: 'N/A' };
  }, [storeOwner, fetchedOwner, ownerQueryEnabled, ownerFetchErrored]);

  // Dialog state
  const [isEditPanelOpen, setIsEditPanelOpen] = useState(false);
  const [isStatusDialogOpen, setIsStatusDialogOpen] = useState(false);
  const [isPhotoDialogOpen, setIsPhotoDialogOpen] = useState(false);
  // Every action on this dog lives in the header Actions menu (MYK9-928; CRUD standard
  // decision 6). The page shows the dog to its viewer only once access is checked, and the
  // rail button and hero ⋮ these replace had no narrower gate. The hero keeps its camera
  // button and status badge: controls on the thing itself, not a menu. All three write the
  // dog, so all three follow canEditDog.
  usePageEditAction({
    kind: 'dog',
    enabled: canEditDog,
    run: () => setIsEditPanelOpen(true),
    title: dog.callName,
    extras: canEditDog
      ? [
          {
            id: 'photo',
            label: 'Change photo',
            icon: 'photo',
            run: () => setIsPhotoDialogOpen(true),
          },
          {
            id: 'status',
            label: 'Change status',
            icon: 'status',
            run: () => setIsStatusDialogOpen(true),
          },
        ]
      : [],
  });
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  // The raw File is what we upload to Storage; photoPreview is only the data-URL
  // shown in the dialog. Keeping just the preview was the original bug.
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [isPhotoDragging, setIsPhotoDragging] = useState(false);
  const [isSavingPhoto, setIsSavingPhoto] = useState(false);
  const savingPhotoRef = useRef(false);
  const [updatedDog, setUpdatedDog] = useState<Dog>(dog);
  const [showCelebration, setShowCelebration] = useState(false);

  useEffect(() => {
    setUpdatedDog(dog);
  }, [dog]);

  const handlePhotoDialogOpen = (open: boolean) => {
    setIsPhotoDialogOpen(open);
    if (!open) {
      setPhotoPreview(null);
      setPhotoFile(null);
    }
  };

  const handlePhotoDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsPhotoDragging(false);
    const files = e.dataTransfer.files;
    if (files && files.length > 0) {
      const file = files[0];
      const validation = validateImageFile(file);
      if (!validation.valid) {
        toast.error(validation.error);
        return;
      }
      setPhotoFile(file);
      const reader = new FileReader();
      reader.onload = ev => setPhotoPreview(ev.target?.result as string);
      reader.onerror = () => toast.error('Failed to read the image file');
      reader.readAsDataURL(file);
    }
  };

  const handlePhotoDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsPhotoDragging(true);
  };

  const handlePhotoDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsPhotoDragging(false);
  };

  const handlePhotoFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const validation = validateImageFile(file);
      if (!validation.valid) {
        toast.error(validation.error);
        e.target.value = '';
        return;
      }
      setPhotoFile(file);
      const reader = new FileReader();
      reader.onload = ev => setPhotoPreview(ev.target?.result as string);
      reader.onerror = () => toast.error('Failed to read the image file');
      reader.readAsDataURL(file);
    }
  };

  // Upload the selected file to Storage and persist the URL to the dog row.
  // Returns true only when the photo is actually saved, so the dialog can gate
  // its success toast/celebration on a real save instead of a no-op.
  const handlePhotoSave = async (): Promise<boolean> => {
    if (!photoFile) {
      toast.error('No photo selected');
      return false;
    }
    if (savingPhotoRef.current) return false;
    savingPhotoRef.current = true;
    setIsSavingPhoto(true);
    try {
      const result = await saveDogPhoto({
        ownerId: updatedDog.ownerId,
        dogId: updatedDog.id,
        file: photoFile,
        onUpdate,
      });
      if (!result.success || !result.dog) {
        toast.error(result.error ?? 'Failed to update photo. Please try again.');
        return false;
      }
      setUpdatedDog(result.dog);
      setIsPhotoDialogOpen(false);
      setPhotoPreview(null);
      setPhotoFile(null);
      return true;
    } catch (error) {
      logger.error('Dog photo save failed', 'dogs', { dogId: updatedDog.id }, error as Error);
      toast.error('Failed to update photo. Please try again.');
      return false;
    } finally {
      savingPhotoRef.current = false;
      setIsSavingPhoto(false);
    }
  };

  const handleStatusSave = async (status: DogStatus, deceasedDate?: string) => {
    if (onUpdate) {
      const result = await onUpdate(updatedDog.id, { status, deceasedDate });
      if (result) {
        setUpdatedDog(prev => ({ ...prev, status, deceasedDate }));
        toast.success(`Status updated to ${status}`);
      }
    }
  };

  // Stable identity: this is passed to the rail AND, through DogDialogs, into
  // DogEditPanel's context memo — an inline arrow would give that memo a new
  // object on every render of this page.
  const openStatusDialog = useCallback(() => setIsStatusDialogOpen(true), []);

  const breadcrumbItems = useBreadcrumb({
    currentPage: 'dog',
    dog: updatedDog,
    fromPerson,
  });

  // The rail is the only registration summary on the page, so it has to carry
  // the failure too: without `isError`, an errored read looks exactly like an
  // empty one and the dog reads as having no registrations.
  const {
    data: railRead,
    isError: registrationsFailed,
    isLoading: registrationsLoading,
    refetch: refetchRegistrations,
  } = useRailRegistrationsQuery(updatedDog.id);

  const enterShowHref = isSecretary ? undefined : withEntryDogContext('/shows', updatedDog.id);

  return (
    <>
      <PageShell>
        <PageHeader
          breadcrumbs={toPageHeaderCrumbs(breadcrumbItems, `/dogs/${updatedDog.id}`)}
          title={getDogDisplayName(updatedDog)}
          omitTitle
          actions={
            embedded ? (
              <CloseDetailLink to={`/dogs${dogFiltersQuery(searchParams)}`} label="Close dog" />
            ) : undefined
          }
        />
        <DogHero
          dog={updatedDog}
          onPhotoDialogOpen={canEditDog ? () => handlePhotoDialogOpen(true) : undefined}
          onStatusDialogOpen={canEditDog ? openStatusDialog : undefined}
          headingRef={headingRef}
          enterShowHref={enterShowHref}
          career={
            <DogCareer
              dogId={updatedDog.id}
              seesWholeHistory={isPrimaryOwner}
              linked={!isSecretary}
            />
          }
        />
        {/* About sits beside the content where the page has room for both, below it where it
            does not. Measured on this box, so a list's detail pane decides for itself. */}
        <div className="dog-layout">
          <div className="dog-layout-row">
            {/* A plain container, not a landmark: the app shell's <main> already owns that role (MYK9-2893). */}
            <div className="min-w-0 flex-1">
              <DogDetailsTabs
                dog={updatedDog}
                role={isSecretary ? 'secretary' : 'exhibitor'}
                canEditRegistrations={canManageRegistrations}
                ownEntry={isPrimaryOwner}
                coOwner={isCoOwner}
                welcomeActions={{
                  onEditDetails: canEditDog ? () => setIsEditPanelOpen(true) : undefined,
                  onAddPhoto: canEditDog ? () => handlePhotoDialogOpen(true) : undefined,
                  onAddRegistration: canAddRegistration ? openAddRegistration : undefined,
                  findShowHref: enterShowHref,
                }}
              />
            </div>
            <DogIdentityRail
              dog={updatedDog}
              owner={owner}
              registrations={railRead?.registrations}
              onAddRegistration={canAddRegistration ? openAddRegistration : undefined}
              onManageRegistrations={
                canManageRegistrations ? () => setIsManageRegistrationsOpen(true) : undefined
              }
              registrationsFailed={registrationsFailed}
              registrationsLoading={registrationsLoading}
              registrationsOffline={railRead?.offline ?? false}
              onRetryRegistrations={() => void refetchRegistrations()}
              role={isSecretary ? 'secretary' : 'exhibitor'}
              canOpenOwnerRecord={canOpenOwnerRecord}
            />
          </div>
        </div>
      </PageShell>

      {/* Add and Edit are a mode INSIDE the Manage panel (MYK9-1089), so the
          host below stands down while it is open (`managePanelOpen`): one
          slide-out on screen, never two. Pinned in ownerResolution.test.tsx. */}
      {canManageRegistrations && (
        <ManageRegistrationsPanel
          open={isManageRegistrationsOpen}
          onClose={() => setIsManageRegistrationsOpen(false)}
          dog={updatedDog}
        />
      )}
      {/* Mounted once, for every viewer allowed to add registrations: the rail's Add, the list's per-row Edit
          and Delete (only offered under canManageRegistrations), and the `?addRegistration=true` deep link all
          raise these, so they must not depend on any list being on screen. */}
      {canAddRegistration && (
        <DogRegistrationDialogs
          dog={updatedDog}
          managePanelOpen={isManageRegistrationsOpen}
          autoOpenAddDialog={addRegistrationDogId === dog.id}
          onAddRequestConsumed={() => setAddRegistrationDogId(null)}
        />
      )}

      <DogDialogs
        dog={updatedDog}
        isEditPanelOpen={isEditPanelOpen}
        isPhotoDialogOpen={isPhotoDialogOpen}
        photoPreview={photoPreview}
        isPhotoDragging={isPhotoDragging}
        isSavingPhoto={isSavingPhoto}
        showCelebration={showCelebration}
        userRole={userRole}
        people={people}
        onEditPanelClose={() => setIsEditPanelOpen(false)}
        canDelete={canDeleteDog}
        onStatusDialogOpen={openStatusDialog}
        onDeleteStart={onDeleteStart}
        onDeleted={onDeleted}
        onDeleteFailed={onDeleteFailed}
        onUpdate={onUpdate}
        onPhotoDialogOpen={handlePhotoDialogOpen}
        onPhotoDrop={handlePhotoDrop}
        onPhotoDragOver={handlePhotoDragOver}
        onPhotoDragLeave={handlePhotoDragLeave}
        onPhotoFileInput={handlePhotoFileInput}
        onPhotoSave={handlePhotoSave}
        onSetUpdatedDog={setUpdatedDog}
        onSetShowCelebration={setShowCelebration}
        onSetRecentUpdate={() => {}}
        onSetIsEditPanelOpen={setIsEditPanelOpen}
      />

      <DogStatusDialog
        open={isStatusDialogOpen}
        onOpenChange={setIsStatusDialogOpen}
        dogName={getDogDisplayName(updatedDog)}
        currentStatus={updatedDog.status || 'active'}
        currentDeceasedDate={updatedDog.deceasedDate}
        onSave={handleStatusSave}
      />
    </>
  );
};

export default DogDetailsMain;
