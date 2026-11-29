import React, { useState, useMemo, useRef, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Mail, MapPin, Settings } from 'lucide-react';
import { logger } from '@/services/LoggingService';
import { buildUserEditSavePayload, buildSavedFormDataUpdates } from './userEditSavePayload';
import { notifications } from '@/lib/notifications';
import { uploadProfilePhoto } from '@/services/imageUploadService';
import { useUserStore } from '@/store/userStore';
import { useUpdateUserMutation } from '@/hooks/queries/useUsersQuery';
import UserDetailsTabs from '@/components/users/UserDetails/UserDetailsTabs';
import { PageShell } from '@/components/common/PageShell';
import { CloseDetailLink } from '@/components/layout/CloseDetailLink';
import { peopleFiltersQuery } from '@/hooks/useBrowsePeopleData';
import { useEmbeddedDetail } from '@/components/layout/embeddedDetail';
import { PageHeader } from '@/components/common/PageHeader';
import { toPageHeaderCrumbs } from '@/components/common/pageHeaderCrumbs';
import { buildRecordBreadcrumb, readRecordBackTo } from '@/components/common/recordBackTo';
import { PersonLifecycleBanner } from './PersonLifecycleBanner';
import { restoreUser } from '@/services/database/users';
import { queryKeys } from '@/lib/queryClient';
import { useQueryClient } from '@tanstack/react-query';
import { getUserFriendlyError } from '@/utils/errorMessages';
import { UserRole } from '@/types/auth-types';
import { User as UserType } from '@/types/user-types';
import { useAuthContext } from '@/hooks/useAuthContext';
import { canWriteJudgeQualifications } from '@/features/judges/canWriteJudgeQualifications';
import { useCanEditPerson } from '@/hooks/queries/useCanEditPerson';
import { useRoleBasedPeople } from '@/hooks/useRoleBasedData';
import { RecordPageLayout } from '@/components/layout/record';
import type { PropertySectionConfig } from '@/components/layout/record';
import { extractPersonName, buildFormData } from './userDetailsTypes';
import HeroProfileCard from './HeroProfileCard';
import { canDeletePerson } from './personDeleteGate';
import JudgeQualificationsCard from './JudgeQualificationsCard';
import JudgeAvailabilityCard from './JudgeAvailabilityCard';
import UserDetailsDialogs from './UserDetailsDialogs';
import AccountStatusDialog from '@/components/users/AccountStatusDialog';
import type { AccountStatus } from '@/components/users/AccountStatusDialog';
import { useSendUserInvitation } from './useSendUserInvitation';
import { signInStatusRows } from './signInStatusRows';
import { usePersonSignInStatus } from '@/hooks/queries/usePersonSignInStatus';
import { usePageEditAction } from '@/features/actions/pageEditTarget';
import '@/styles/myk9-user-details.css';
import '@/styles/myk9-show-details.css';

interface UserDetailsViewProps {
  person: UserType;
}

const UserDetailsView: React.FC<UserDetailsViewProps> = ({ person }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const closeTo = `/people${peopleFiltersQuery(new URLSearchParams(location.search))}`;
  const embedded = useEmbeddedDetail();
  const { user: currentUser, hasPermission, getUserRoles } = useAuthContext();
  const { loadUsers } = useUserStore();
  const updateUserMutation = useUpdateUserMutation();
  const { people } = useRoleBasedPeople();
  const queryClient = useQueryClient();

  // A removed person can be read (MYK9-153) but not edited, and the one action
  // that applies is putting them back. Restore goes through the same service the
  // roster and Deleted Items use, so the three surfaces cannot drift.
  const isRemoved = Boolean(person.deletedAt);
  const canRestore = hasPermission('admin:manage');
  const [isRestoring, setIsRestoring] = useState(false);
  const [accountStatus, setAccountStatus] = useState<AccountStatus>(person.status ?? 'active');
  const [isStatusDialogOpen, setIsStatusDialogOpen] = useState(false);
  const { firstName, lastName, fullName } = extractPersonName(person);

  const canManageStatus = hasPermission('admin:manage') && !isRemoved;
  const isCurrentUser = currentUser?.id === person.id || currentUser?.id === person.user_id;
  const statusActionDisabled = accountStatus === 'active' && isCurrentUser;

  const handleRestore = useCallback(async () => {
    if (isRestoring) return;
    setIsRestoring(true);
    try {
      const { error } = await restoreUser(person.id);
      if (error) throw error;
      await queryClient.invalidateQueries({ queryKey: queryKeys.users.all });
      loadUsers();
      notifications.success(`${extractPersonName(person).fullName} was restored`);
    } catch (err) {
      notifications.error(getUserFriendlyError(err, 'Failed to restore person'));
    } finally {
      setIsRestoring(false);
    }
  }, [isRestoring, person, queryClient, loadUsers]);

  const handleStatusChange = useCallback(async () => {
    const nextStatus: AccountStatus = accountStatus === 'suspended' ? 'active' : 'suspended';
    try {
      await updateUserMutation.mutateAsync({
        id: person.id,
        updates: { status: nextStatus },
      });
      setAccountStatus(nextStatus);
      setIsStatusDialogOpen(false);
      notifications.success(
        `${fullName} was ${nextStatus === 'suspended' ? 'suspended' : 'reinstated'}`
      );
    } catch (err) {
      notifications.error(getUserFriendlyError(err, 'Failed to update account status'));
    }
  }, [accountStatus, fullName, person.id, updateUserMutation]);

  // MYK9-134: giving an existing person sign-in access. `user_id` is the mapped
  // people.auth_user_id — absent means this record is a contact only and nobody
  // can log in as them.
  const { sendInvitation, isSending } = useSendUserInvitation();
  const hasSignInAccount = Boolean(person.user_id);
  const canInvite = hasPermission('admin:manage');
  const signInStatus = usePersonSignInStatus(person.id, canInvite && !isRemoved);

  const [isPhotoModalOpen, setIsPhotoModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  // The server's people_update rule, asked before offering Edit or Change Photo, so a
  // viewer who may only READ this person (any secretary) is never handed a save the server
  // refuses (MYK9-1134). The viewer's own record and site admins are decided locally.
  const canEditPerson =
    useCanEditPerson(person.id, isCurrentUser || hasPermission('admin:manage')) && !isRemoved;
  // Every action on this person lives in the header Actions menu (CRUD standard decision 6),
  // each offered only while the person is live: a removed record is readable, not editable,
  // and its banner says so. Delete is the Edit panel's footer button, never a menu item.
  usePageEditAction({
    kind: 'person',
    enabled: canEditPerson,
    run: () => setIsEditModalOpen(true),
    title: fullName,
    extras: isRemoved
      ? []
      : [
          ...(canEditPerson
            ? [
                {
                  id: 'photo',
                  label: 'Change Photo',
                  icon: 'photo' as const,
                  run: () => setIsPhotoModalOpen(true),
                },
              ]
            : []),
          ...(canInvite
            ? [
                {
                  id: 'send-invitation',
                  label: hasSignInAccount ? 'Send Sign-In Link' : 'Send Invitation',
                  icon: 'send' as const,
                  disabledReason: isSending ? 'Sending…' : undefined,
                  run: () =>
                    sendInvitation({
                      personId: person.id,
                      email: person.email,
                      firstName,
                      roleNames: (person.roles ?? []).map(String),
                    }),
                },
              ]
            : []),
          ...(canManageStatus
            ? [
                {
                  id: 'status',
                  label: accountStatus === 'suspended' ? 'Reinstate account' : 'Suspend account',
                  icon: 'status' as const,
                  disabledReason: statusActionDisabled
                    ? 'You cannot suspend your own account'
                    : undefined,
                  run: () => setIsStatusDialogOpen(true),
                },
              ]
            : []),
        ],
  });
  const [isQualificationsPanelOpen, setIsQualificationsPanelOpen] = useState(false);
  // Name the list the user actually came in through — a site admin arriving from
  // /admin/users gets Admin > Users > {name}, and "Users" returns to that exact
  // roster, filters and page intact.
  const breadcrumbItems = useMemo(
    () =>
      buildRecordBreadcrumb(
        readRecordBackTo(location.state),
        { label: 'People', href: '/people' },
        fullName
      ),
    [location.state, fullName]
  );

  const [formData, setFormData] = useState(buildFormData(person));
  const [isDragging, setIsDragging] = useState(false);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isSavingPhoto, setIsSavingPhoto] = useState(false);
  const photoSaveInFlight = useRef(false);

  // MYK9-2382: role lists can hide a judge, so writers see the card; a removed person's is read-only.
  const canAddQualifications = canWriteJudgeQualifications(role => getUserRoles().includes(role));
  const canManageQualifications = () => {
    if (isRemoved) return false;
    if (canAddQualifications || hasPermission('admin:manage')) return true;
    if (hasPermission('show:manage')) return true;
    if (person.id && currentUser?.id === person.id) {
      return hasPermission('judge:manage_qualifications') || hasPermission('user:update');
    }
    return false;
  };

  // Sync formData when navigating to a different person (ID changes).
  // Using person.id (stable string) avoids re-running when React Query returns a new
  // object reference for the same person after a background refetch.
  React.useEffect(() => {
    if (person) {
      setFormData(buildFormData(person));
      setAccountStatus(person.status ?? 'active');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [person?.id]);

  const leaveAfterDelete = useCallback(() => {
    const remainingPeople = people.filter(p => p.id !== person.id);
    if (remainingPeople.length > 0) {
      navigate(`/people/${remainingPeople[0].id}`, { replace: true });
    } else {
      navigate('/people', { replace: true });
    }
  }, [people, person.id, navigate]);

  const handleQualificationsSaved = () => {
    loadUsers();
  };

  // EditPanelWrapper keeps the panel open and reports the error only when this
  // throws, so a refused save (e.g. MYK9-710's email lock) must propagate. The
  // page's displayed values change only once the update has succeeded.
  const handleUserEditSave = async (userData: Partial<UserType>) => {
    logger.debug('Saving user data', 'users', { userId: person.id });
    try {
      await updateUserMutation.mutateAsync({
        id: person.id,
        updates: buildUserEditSavePayload(userData),
      });
    } catch (error) {
      logger.error('Failed to save user data', 'users', { userId: person.id }, error as Error);
      throw error;
    }
    setFormData(prev => ({ ...prev, ...buildSavedFormDataUpdates(userData) }));
    logger.info('User data saved successfully', 'users', { userId: person.id });
  };

  const handleFileUpload = (file: File) => {
    if (file.type.startsWith('image/')) {
      setSelectedFile(file);
      const reader = new FileReader();
      reader.onload = e => {
        const result = e.target?.result as string;
        setPreviewImage(result);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFileUpload(file);
  };

  // Left sidebar: person properties
  const properties: PropertySectionConfig[] = useMemo(() => {
    const sections: PropertySectionConfig[] = [
      {
        key: 'contact',
        title: 'Contact Information',
        icon: Mail,
        iconGradient: 'from-blue-500/10 to-indigo-500/5',
        iconColor: 'text-info ',
        // No First/Last Name rows: the hero heading above this card IS those
        // two values joined, so repeating them adds nothing and pushed Phone —
        // the one fact the hero does not carry — below the fold.
        fields: [
          {
            label: 'Email',
            value: person.email || null,
            render: person.email ? (
              <a
                href={`mailto:${person.email}`}
                className="inline-flex min-h-11 min-w-11 items-center text-sm font-medium text-primary hover:text-primary/80 transition-colors duration-200 hover:underline break-all"
              >
                {person.email}
              </a>
            ) : undefined,
          },
          {
            label: 'Phone',
            value: formData.phone || null,
            render: formData.phone ? (
              <a
                href={`tel:${formData.phone.replace(/[^\d]/g, '')}`}
                className="inline-flex min-h-11 min-w-11 items-center text-sm font-medium text-primary hover:text-primary/80 transition-colors duration-200 hover:underline"
              >
                {formData.phone}
              </a>
            ) : undefined,
          },
        ],
      },
      {
        key: 'address',
        title: 'Address',
        icon: MapPin,
        iconGradient: 'from-green-500/10 to-emerald-500/5',
        iconColor: 'text-success ',
        fields: [
          { label: 'Street', value: formData.address || null },
          { label: 'City', value: formData.city || null },
          { label: 'State', value: formData.state || null },
          { label: 'Zip Code', value: formData.zipCode || null },
        ],
      },
      {
        key: 'account',
        title: 'Account',
        icon: Settings,
        iconGradient: 'from-purple-500/10 to-purple-500/5',
        iconColor: 'text-purple-600 dark:text-purple-400',
        fields: [
          {
            label: 'Member Since',
            value: person.createdAt
              ? new Date(person.createdAt).toLocaleDateString('en-US', {
                  month: 'long',
                  year: 'numeric',
                })
              : null,
          },
          // INTENT: report whether this person can actually sign in. This was a
          // literal 'Active' for everyone, including contact records with no
          // auth identity at all — the same "the UI says it worked" failure as
          // MYK9-131. `user_id` is the mapped people.auth_user_id. MYK9-134.
          // Site admins get the server's answer (account, email confirmed, last
          // sign-in); everyone else keeps the one row. See signInStatusRows.
          ...signInStatusRows({
            isSiteAdmin: canInvite,
            suspended: accountStatus === 'suspended',
            hasUserId: Boolean(person.user_id),
            query: signInStatus,
          }),
          {
            label: 'Roles',
            value: person.roles?.length ? person.roles.join(', ') : null,
          },
        ],
      },
    ];

    return sections;
  }, [accountStatus, person, formData, canInvite, signInStatus]);

  const centerContent = (
    <div className="space-y-6">
      {(person.roles?.includes(UserRole.JUDGE) || (!isRemoved && canAddQualifications)) && (
        <JudgeQualificationsCard
          personId={person.id}
          canManageQualifications={canManageQualifications()}
          onManageQualifications={() => setIsQualificationsPanelOpen(true)}
        />
      )}

      {person.roles?.includes(UserRole.JUDGE) && <JudgeAvailabilityCard personId={person.id} />}

      <UserDetailsTabs selectedUser={person} />
    </div>
  );

  return (
    <>
      <PageShell>
        <RecordPageLayout
          storageKey="myk9:person"
          actions={embedded ? <CloseDetailLink to={closeTo} label="Close person" /> : undefined}
          breadcrumb={
            <PageHeader
              breadcrumbs={toPageHeaderCrumbs(breadcrumbItems, location.pathname)}
              title={fullName}
              omitTitle
            />
          }
          banner={
            <PersonLifecycleBanner
              deletedAt={person.deletedAt}
              status={accountStatus}
              {...(isRemoved && canRestore ? { onRestore: handleRestore } : {})}
              isRestoring={isRestoring}
            />
          }
          hero={
            <HeroProfileCard
              person={person}
              firstName={firstName}
              lastName={lastName}
              fullName={fullName}
              photo={formData.photo}
              onEditPhoto={canEditPerson ? () => setIsPhotoModalOpen(true) : undefined}
            />
          }
          properties={properties}
          tabsContent={centerContent}
        />
      </PageShell>

      {/* Dialogs and panels: OUTSIDE PageShell. SlideOverPanel is not portaled, so inside
          the shell's `space-y-6` a fixed overlay would pick up a 24px top margin. */}
      <UserDetailsDialogs
        person={person}
        formData={{
          name: formData.name,
          photo: formData.photo,
        }}
        isEditModalOpen={isEditModalOpen}
        setIsEditModalOpen={setIsEditModalOpen}
        isPhotoModalOpen={isPhotoModalOpen}
        setIsPhotoModalOpen={open => {
          setIsPhotoModalOpen(open);
          if (!open) {
            setPreviewImage(null);
            setSelectedFile(null);
          }
        }}
        isQualificationsPanelOpen={isQualificationsPanelOpen}
        setIsQualificationsPanelOpen={setIsQualificationsPanelOpen}
        previewImage={previewImage}
        setPreviewImage={setPreviewImage}
        isDragging={isDragging}
        onDrop={handleDrop}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onPersonDeleted={leaveAfterDelete}
        canDelete={
          !isRemoved && canDeletePerson(person, { id: currentUser?.id, roles: getUserRoles() })
        }
        onUserEditSave={handleUserEditSave}
        onQualificationsSaved={handleQualificationsSaved}
        isSavingPhoto={isSavingPhoto}
        onPhotoSave={async () => {
          if (!selectedFile || photoSaveInFlight.current) return;
          photoSaveInFlight.current = true;
          setIsSavingPhoto(true);
          try {
            const upload = await uploadProfilePhoto(selectedFile);
            if (!upload.success || !upload.url) {
              notifications.error(upload.error ?? 'Failed to upload photo');
              return;
            }
            await updateUserMutation.mutateAsync({
              id: person.id,
              updates: { profileImage: upload.url },
            });
            setFormData(prev => ({ ...prev, photo: upload.url! }));
            setIsPhotoModalOpen(false);
            setPreviewImage(null);
            setSelectedFile(null);
            notifications.success('Photo updated successfully');
          } catch {
            notifications.error('Failed to save photo. Please try again.');
          } finally {
            setIsSavingPhoto(false);
            photoSaveInFlight.current = false;
          }
        }}
        onFileInput={e => {
          const file = e.target.files?.[0];
          if (file) handleFileUpload(file);
        }}
      />

      {canManageStatus && (
        <AccountStatusDialog
          open={isStatusDialogOpen}
          onOpenChange={setIsStatusDialogOpen}
          userName={fullName}
          status={accountStatus}
          onConfirm={handleStatusChange}
          isUpdating={updateUserMutation.isPending}
        />
      )}
    </>
  );
};

export default UserDetailsView;
