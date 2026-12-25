import React, { useState, useCallback, useMemo, useEffect } from 'react';
import { EditPanelWrapper } from './EditPanelWrapper';
import { addedMessage, savedMessage } from './panelSaveErrors';
import { useEditPanel } from './useEditPanel';
import { JudgeQualificationPanel } from './JudgeQualificationPanel';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { User, Phone, Award, CalendarDays, LifeBuoy } from 'lucide-react';
import { UserRole } from '@/types/auth-types';
import { PersonSummary } from '@/features/support/personSummary/PersonSummary';
import ProfilePhotoDialog from '@/components/users/ProfilePhotoDialog';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useRBAC } from '@/hooks/useRBAC';
import type { JudgeInfo } from '@/types/user-types';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/queryClient';
import { logger } from '@/services/LoggingService';
import { notifications } from '@/lib/notifications';
import { useUserStore } from '@/store/userStore';
import AvailabilityFormFields from '@/components/judges/AvailabilityFormFields';

import type { UserEditPanelProps, UserFormData } from './UserEditPanel.types';
import type { EditPanelSaveContext } from './EditPanelWrapper.types';
import {
  userEditFormSchema,
  userCreateFormSchema,
  userToFormData,
  formDataToUser,
} from './UserEditPanel.helpers';
import { usePanelValidationNavigation } from './usePanelValidationNavigation';
import {
  USER_CREATE_TABS,
  locateUserField,
  type UserTabValue,
} from './UserEditPanel.validationTab';
import { BasicInfoTab } from './BasicInfoTab';
import { ContactInfoTab } from './ContactInfoTab';
import { QualificationsTab } from './QualificationsTab';
import { ComplimentaryPremiumSection } from './ComplimentaryPremiumSection';
import { usePendingPhotoPick } from '@/hooks/usePhotoPick';
import { warnPhotoNotSaved } from './formPhoto';
import { userDataWithPhoto } from './userPhotoSave';

// Re-export types for consumers that may need them
export type { UserEditPanelProps, UserFormData } from './UserEditPanel.types';

const TAB_TRIGGER_CLASS = 'gap-2 rounded-lg transition-all duration-300';

function tabColumns(isJudge: boolean, hasSupport: boolean): string {
  const count = 2 + (isJudge ? 2 : 0) + (hasSupport ? 1 : 0);
  return count === 5
    ? 'grid-cols-5'
    : count === 4
      ? 'grid-cols-4'
      : count === 3
        ? 'grid-cols-3'
        : 'grid-cols-2';
}

// Form content component
const UserEditForm: React.FC<{
  userId: string;
  activeTab: UserTabValue;
  onTabChange: (tab: UserTabValue) => void;
  notice?: React.ReactNode;
  hideRoleAssignmentNote?: boolean | undefined;
  supportSummary?: UserEditPanelProps['supportSummary'];
}> = ({ userId, activeTab, onTabChange, notice, hideRoleAssignmentNote, supportSummary }) => {
  const queryClient = useQueryClient();
  const { data, form, requestTab } = useEditPanel<UserFormData>();
  const { user: currentUser, hasRole } = useAuthContext();
  const { hasPermission } = useRBAC();
  // MYK9-2400: crosses clubs and carries support tickets and error logs: site admins only.
  const showSupportTab = !!userId && !!supportSummary && hasRole(UserRole.SITE_ADMIN);
  const { loadUsers } = useUserStore();

  // Judge qualifications panel state
  const [isQualificationsPanelOpen, setIsQualificationsPanelOpen] = useState(false);

  // Profile photo dialog state
  const [isPhotoModalOpen, setIsPhotoModalOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  // Judge availability state
  const isJudge = data.roles.includes('judge');
  const [availability, setAvailability] = useState<JudgeInfo['availability']>({
    startDate: null,
    endDate: null,
    blackoutDates: [],
    maxShowsPerMonth: 4,
    travelRadius: 100,
  });
  const [availabilityLoaded, setAvailabilityLoaded] = useState(false);

  // Load availability from DB on mount for judges
  useEffect(() => {
    if (!isJudge || availabilityLoaded) return;
    let cancelled = false;

    const loadAvailability = async () => {
      try {
        const { getJudgeAvailabilityByPersonId } = await import('@/services/database/judges');
        const { mapDbAvailabilityToUI } = await import('@/services/mappers/userMappers');
        const dbData = await getJudgeAvailabilityByPersonId(userId);
        if (!cancelled && dbData) {
          setAvailability(mapDbAvailabilityToUI(dbData));
        }
      } catch {
        // No availability record -- use defaults
      } finally {
        if (!cancelled) setAvailabilityLoaded(true);
      }
    };

    loadAvailability();
    return () => {
      cancelled = true;
    };
  }, [isJudge, userId, availabilityLoaded]);

  const handleAvailabilityChange = useCallback(
    (field: keyof JudgeInfo['availability'], value: unknown) => {
      setAvailability(prev => ({ ...prev, [field]: value }));
    },
    []
  );

  const handleAvailabilitySave = useCallback(async () => {
    try {
      const { upsertJudgeAvailability } = await import('@/services/database/judges');
      const { mapUIAvailabilityToDb } = await import('@/services/mappers/userMappers');

      await upsertJudgeAvailability(mapUIAvailabilityToDb(userId, availability));

      queryClient.invalidateQueries({ queryKey: queryKeys.users.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.users.detail(userId) });
      loadUsers();

      notifications.success('Availability saved');
    } catch (error) {
      logger.error('Failed to save availability', 'judges', { userId }, error as Error);
      notifications.error('Failed to save availability');
    }
  }, [availability, userId, queryClient, loadUsers]);

  // Check permissions
  const canEditQualifications = useMemo(() => {
    if (hasPermission('admin:manage')) return true;
    if (hasPermission('show:manage')) return true;
    if (currentUser?.id) {
      return hasPermission('judge:manage_qualifications') || hasPermission('user:update');
    }
    return false;
  }, [hasPermission, currentUser?.id]);

  const canEditAdvancedFields = useMemo(() => {
    return hasPermission('admin:manage') || hasPermission('user:manage_advanced');
  }, [hasPermission]);

  // Shared by drag & drop and the file input
  const { pick, clearPick, handleFileUpload } = usePendingPhotoPick('person', isPhotoModalOpen);

  // Drag & drop handlers
  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setIsDragging(false);
      const file = e.dataTransfer.files[0];
      if (file) {
        handleFileUpload(file);
      }
    },
    [handleFileUpload]
  );

  const handleFileInput = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) {
        handleFileUpload(file);
      }
    },
    [handleFileUpload]
  );

  // Callback when qualifications panel saves successfully (panel handles its own close)
  const handleQualificationsSaved = useCallback(() => {
    loadUsers();
  }, [loadUsers]);

  return (
    <div className="space-y-6 p-6">
      {notice}
      <Tabs
        value={activeTab}
        onValueChange={value =>
          requestTab ? requestTab(value) : onTabChange(value as UserTabValue)
        }
        className="w-full"
      >
        <TabsList
          className={`grid w-full ${tabColumns(isJudge, showSupportTab)} bg-transparent bg-gradient-to-r from-muted/50 to-muted/30 border border-border/30 rounded-xl p-1 transition-all duration-300 ease-out`}
        >
          <TabsTrigger value="basic" className={TAB_TRIGGER_CLASS}>
            <User className="h-4 w-4" />
            Basic Info
          </TabsTrigger>
          <TabsTrigger value="contact" className={TAB_TRIGGER_CLASS}>
            <Phone className="h-4 w-4" />
            Contact
          </TabsTrigger>
          {showSupportTab && (
            <TabsTrigger value="support" className={TAB_TRIGGER_CLASS}>
              <LifeBuoy className="h-4 w-4" />
              Support
            </TabsTrigger>
          )}
          {isJudge && (
            <TabsTrigger value="qualifications" className={TAB_TRIGGER_CLASS}>
              <Award className="h-4 w-4" />
              Qualifications
            </TabsTrigger>
          )}
          {isJudge && (
            <TabsTrigger value="availability" className={TAB_TRIGGER_CLASS}>
              <CalendarDays className="h-4 w-4" />
              Availability
            </TabsTrigger>
          )}
        </TabsList>

        {/* Basic Information Tab */}
        <TabsContent
          value="basic"
          className="space-y-6 animate-in slide-in-from-bottom-2 duration-300 ease-out"
        >
          <BasicInfoTab
            personId={userId}
            hasAdminPermission={hasPermission('admin:manage')}
            canEditAdvancedFields={canEditAdvancedFields}
            onOpenPhotoModal={() => setIsPhotoModalOpen(true)}
            isCreate={!userId}
            hideRoleAssignmentNote={hideRoleAssignmentNote}
          />

          {hasPermission('admin:manage') && userId && (
            <ComplimentaryPremiumSection personId={userId} />
          )}
        </TabsContent>

        {/* Contact Information Tab */}
        <TabsContent
          value="contact"
          className="space-y-6 animate-in slide-in-from-bottom-2 duration-300 ease-out"
        >
          <ContactInfoTab canEditAdvancedFields={canEditAdvancedFields} isCreate={!userId} />
        </TabsContent>

        {/* Support summary - site admins only (MYK9-2400) */}
        {showSupportTab && supportSummary && (
          <TabsContent
            value="support"
            className="space-y-6 animate-in slide-in-from-bottom-2 duration-300 ease-out"
          >
            <PersonSummary personId={userId} email={supportSummary.email} />
          </TabsContent>
        )}

        {/* Qualifications Tab - Only for Judges */}
        {isJudge && (
          <TabsContent
            value="qualifications"
            className="space-y-6 animate-in slide-in-from-bottom-2 duration-300 ease-out"
          >
            <QualificationsTab
              personId={userId}
              canEditQualifications={canEditQualifications}
              onManageQualifications={() => setIsQualificationsPanelOpen(true)}
            />
          </TabsContent>
        )}

        {/* Availability Tab - Only for Judges */}
        {isJudge && (
          <TabsContent
            value="availability"
            className="space-y-6 animate-in slide-in-from-bottom-2 duration-300 ease-out"
          >
            <Card className="transition-all duration-200 hover:shadow-md hover:shadow-primary/5">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <CalendarDays className="h-5 w-5" />
                  Judge Availability
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <AvailabilityFormFields
                  availability={availability}
                  onFieldChange={handleAvailabilityChange}
                />

                <Separator />

                <div className="flex justify-end">
                  <Button onClick={handleAvailabilitySave} className="gap-2">
                    <CalendarDays className="h-4 w-4" />
                    Save Availability
                  </Button>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        )}
      </Tabs>

      {/* Judge Qualifications Panel */}
      {canEditQualifications && (
        <JudgeQualificationPanel
          open={isQualificationsPanelOpen}
          onClose={() => setIsQualificationsPanelOpen(false)}
          userId={userId}
          userName={`${data.firstName} ${data.lastName}`}
          onSaved={handleQualificationsSaved}
        />
      )}

      {/* Profile Photo Dialog */}
      <ProfilePhotoDialog
        open={isPhotoModalOpen}
        onOpenChange={setIsPhotoModalOpen}
        previewImage={pick?.previewUrl ?? null}
        currentPhoto={data.pendingPhoto?.previewUrl || data.profileImage || ''}
        isDragging={isDragging}
        onDrop={handleDrop}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onFileInput={handleFileInput}
        onCancel={() => {
          setIsPhotoModalOpen(false);
          clearPick();
        }}
        onSave={() => {
          if (pick) form?.setValue('pendingPhoto', pick);
          setIsPhotoModalOpen(false);
          clearPick();
        }}
      />
    </div>
  );
};

// Main component
export const UserEditPanel: React.FC<UserEditPanelProps> = ({
  open,
  onClose,
  userId,
  userName,
  initialUserData,
  onSave,
  enableAutoSave = false,
  onDelete,
  variant,
  closeRequestRef,
  onExited,
  notice,
  onBeforeNext,
  onDataChange,
  hideRoleAssignmentNote,
  supportSummary,
  // showAdvancedFields = false,
}) => {
  const isCreateMode = !userId;
  // A failed save, or Next, moves to the tab holding the first invalid field.
  const { activeTab, setActiveTab, handleValidationFail } =
    usePanelValidationNavigation<UserTabValue>(
      supportSummary?.open ? 'support' : 'basic',
      locateUserField,
      open
    );
  const title = isCreateMode ? 'Add Person' : 'Edit Person';
  const subtitle = isCreateMode ? 'Add a person profile' : `Editing profile for ${userName}`;
  // Convert user data to form data
  const initialFormData = useMemo(() => userToFormData(initialUserData), [initialUserData]);

  // Add Person has no stored values to protect, so its save carries every field.
  const baseline = isCreateMode ? undefined : initialFormData;
  const schema = useMemo(
    () => (baseline ? userEditFormSchema(baseline) : userCreateFormSchema),
    [baseline]
  );
  // Stable identity: the wrapper re-runs its data effect whenever this changes.
  const handleDataChange = useCallback(
    (data: UserFormData) => onDataChange?.(formDataToUser(data, baseline)),
    [onDataChange, baseline]
  );

  // Handle save — persist profile data. Role assignments have their own
  // scope-aware surface in User Management.
  const handleSave = useCallback(
    async (formData: UserFormData, context: EditPanelSaveContext) => {
      if (!onSave) return;
      const { userData, photoFailed } = await userDataWithPhoto(
        formData,
        baseline,
        initialFormData
      );
      // Forward the context so a create can route to its record inside runSelfNavigation.
      await onSave(userData, context);
      if (photoFailed) warnPhotoNotSaved('person');
    },
    [onSave, baseline, initialFormData]
  );

  return (
    <EditPanelWrapper<UserFormData>
      open={open}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      size="xl"
      initialData={initialFormData}
      onSave={handleSave}
      schema={schema}
      enableAutoSave={enableAutoSave}
      saveLabel={isCreateMode ? 'Add Person' : 'Save Changes'}
      cancelLabel="Cancel"
      onDelete={isCreateMode ? undefined : onDelete}
      {...(variant ? { variant } : {})}
      {...(closeRequestRef ? { closeRequestRef } : {})}
      {...(onExited ? { onExited } : {})}
      onValidationFail={handleValidationFail}
      // A valid create form saves without a further edit.
      forceHasChanges={isCreateMode}
      {...(onDataChange ? { onDataChange: handleDataChange } : {})}
      {...(isCreateMode
        ? {
            steps: {
              mode: 'create' as const,
              tabs: USER_CREATE_TABS,
              activeTab,
              onTabChange: (tab: string) => setActiveTab(tab as UserTabValue),
              locate: locateUserField,
              ...(onBeforeNext
                ? {
                    beforeNext: (_tab: string, data: unknown) =>
                      onBeforeNext(formDataToUser(data as UserFormData, baseline)),
                  }
                : {}),
            },
          }
        : {})}
      successMessage={data => {
        const name = `${data.firstName} ${data.lastName}`.trim() || userName;
        return isCreateMode ? addedMessage(name, 'Person') : savedMessage(name, 'Person');
      }}
    >
      <UserEditForm
        userId={userId}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        notice={notice}
        hideRoleAssignmentNote={hideRoleAssignmentNote}
        supportSummary={supportSummary}
      />
    </EditPanelWrapper>
  );
};

export default UserEditPanel;
