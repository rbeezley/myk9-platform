import React, { useState, useCallback, useMemo } from 'react';
import {
  EditPanelWrapper,
  type EditPanelDeleteOption,
  type EditPanelSaveContext,
} from './EditPanelWrapper';
import { addedMessage, savedMessage } from './panelSaveErrors';
import { useEditPanel } from './useEditPanel';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FormField } from '@/components/common/FormField';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { WithdrawalPolicyCard } from '@/components/shows/WithdrawalPolicyCard';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Building, Camera } from 'lucide-react';
import ClubPhotoDialog from '@/components/clubs/ClubPhotoDialog';
import { AccentColorPicker } from '@/components/ui/accent-color-picker';
import type { Club } from '@/types/club-types';
import { PremiumTemplatesTab } from './ClubEditPanel/PremiumTemplatesTab';
import { onDemandOnline } from '@/components/common/onDemandOnline';
import { ClubTabsList } from './ClubEditPanel/ClubTabsList';
import {
  CLUB_TAB_LABEL,
  CLUB_TAB_ORDER,
  locateInvalidField,
  type ClubTabValue,
} from './ClubEditPanel/validationTab';
import { ClubContactCard } from './ClubEditPanel/ClubContactCard';
import { clubToFormData, type ClubEditFormData } from './ClubEditPanel/formData';
import { usePanelValidationNavigation } from './usePanelValidationNavigation';
import { ClubNumbersCard } from './ClubEditPanel/ClubNumbersCard';
import type { ClubNumbersDraft } from './ClubEditPanel/useClubNumbersDraft';
import { useClubPanelSave } from './ClubEditPanel/useClubPanelSave';
import { useClubSectionDrafts, type ClubSectionDrafts } from './ClubEditPanel/useClubSectionDrafts';
import { usePhotoPick } from '@/hooks/usePhotoPick';

const VenueProfilesSection = onDemandOnline('VenueProfilesSection', () =>
  import('./ClubEditPanel/VenueProfilesSection').then(module => module.VenueProfilesSection)
);

/** Venues lead when they are what was asked for, so nobody scrolls past the templates. */
function PremiumTabSections({
  clubId,
  onClose,
  venuesFirst,
  drafts,
}: {
  clubId: string;
  onClose: (() => void) | undefined;
  venuesFirst: boolean;
  drafts: ClubSectionDrafts;
}) {
  const sections = [
    <PremiumTemplatesTab
      key="templates"
      clubId={clubId}
      onClose={onClose}
      onDirtyChange={drafts.setTemplate}
    />,
    <VenueProfilesSection key="venues" clubId={clubId} onDirtyChange={drafts.setVenue} />,
  ];
  return <>{venuesFirst ? sections.reverse() : sections}</>;
}

interface ClubEditPanelProps {
  open: boolean;
  onClose: () => void;
  clubId: string;
  clubName: string;
  initialClubData: Partial<Club>;
  onSave?: (clubData: Partial<Club>, context: EditPanelSaveContext) => Promise<void>;
  enableAutoSave?: boolean;
  showAdvancedFields?: boolean;
  /** MYK9-3484: open on the Premium tab with the saved venues first. */
  openOnVenues?: boolean;
  /** Set to 'create' when adding a new club. Defaults to 'edit'. */
  mode?: 'create' | 'edit';
  /** "Delete club" in the footer. Edit mode only; omit for a viewer who cannot delete. */
  onDelete?: EditPanelDeleteOption | undefined;
}

// Form content component
const ClubEditForm: React.FC<{
  clubId: string;
  mode: 'create' | 'edit';
  onClose?: () => void;
  activeTab: ClubTabValue;
  onTabChange: (tab: ClubTabValue) => void;
  numbers: ClubNumbersDraft;
  openOnVenues: boolean;
  drafts: ClubSectionDrafts;
}> = ({ clubId, mode, onClose, activeTab, onTabChange, numbers, openOnVenues, drafts }) => {
  const { data, form, requestTab, hasChanges } = useEditPanel<ClubEditFormData>();

  // MYK9-3740: a visited section stays mounted so its own unsaved typing survives a tab change.
  // Premium waits for its first visit so opening the panel does not download it.
  const [premiumVisited, setPremiumVisited] = useState(activeTab === 'premium');
  if (activeTab === 'premium' && !premiumVisited) setPremiumVisited(true);

  // Photo dialog state
  const [isPhotoModalOpen, setIsPhotoModalOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [previewImage, setPreviewImage] = useState<string | null>(null);

  // Handle input changes
  const handleInputChange = useCallback(
    (field: keyof ClubEditFormData) =>
      (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        form?.setValue(field, e.target.value);
      },
    [form]
  );

  // Handle blur to touch field for validation
  const handleBlur = useCallback(
    (field: keyof ClubEditFormData) => () => {
      form?.touchField(field);
    },
    [form]
  );

  // Handle select changes
  const handleSelectChange = useCallback(
    (field: keyof ClubEditFormData) => (value: string) => {
      form?.setValue(field, value);
      form?.touchField(field);
    },
    [form]
  );

  // Shared by drag & drop and the file input
  const handleFileUpload = usePhotoPick('logo', isPhotoModalOpen, setPreviewImage);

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

  // File input handler
  const handleFileInput = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) {
        handleFileUpload(file);
      }
    },
    [handleFileUpload]
  );

  const handlePhotoSave = useCallback(
    (savedImage: string | null) => {
      if (savedImage) {
        form?.setValue('logo', savedImage);
      }
      setIsPhotoModalOpen(false);
      setPreviewImage(null);
    },
    [form]
  );

  const fieldHandlers = { handleInputChange, handleBlur, handleSelectChange };

  return (
    <div className="space-y-6 p-6">
      <Tabs
        value={activeTab}
        onValueChange={value =>
          requestTab ? requestTab(value) : onTabChange(value as ClubTabValue)
        }
        className="w-full"
      >
        <ClubTabsList mode={mode} data={data} errors={form?.errors ?? {}} />

        {/* Basic Information Tab */}
        <TabsContent
          value="basic"
          keepMounted
          className="space-y-6 animate-in slide-in-from-bottom-2 duration-300 ease-out"
        >
          <Card className="transition-all duration-200 hover:shadow-md hover:shadow-primary/5">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Building className="h-5 w-5" />
                Club Information
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Club Logo Section */}
              <div className="flex items-center gap-4 pb-4 border-b border-border/30">
                <Avatar className="h-16 w-16">
                  <AvatarImage src={data.logo} alt={data.name} />
                  <AvatarFallback className="bg-primary/10 text-primary text-lg font-semibold">
                    {data.name?.[0]}
                  </AvatarFallback>
                </Avatar>
                <div className="flex-1 space-y-2">
                  <Label className="text-xs font-medium text-muted-foreground tracking-wide uppercase">
                    Club Logo
                  </Label>
                  <div className="flex gap-2">
                    <Button
                      id="club-logo-button"
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setIsPhotoModalOpen(true)}
                      className="gap-2"
                    >
                      <Camera className="h-4 w-4" />
                      Change Logo
                    </Button>
                    {data.logo && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => form?.setValue('logo', '')}
                        className="gap-2 text-muted-foreground hover:text-destructive"
                      >
                        Remove
                      </Button>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField label="Club Name" fieldId="name" required error={form?.getError('name')}>
                  <Input
                    id="name"
                    value={data.name}
                    onChange={handleInputChange('name')}
                    onBlur={handleBlur('name')}
                    placeholder="Enter club name"
                    {...form?.getFieldProps('name')}
                  />
                </FormField>
              </div>

              {mode === 'create' && (
                <p className="text-sm text-muted-foreground">
                  After the club is added, enter its AKC, UKC or ASCA club numbers from Edit Club on
                  the club page.
                </p>
              )}

              <FormField label="Description" fieldId="description">
                <textarea
                  id="description"
                  value={data.description || ''}
                  onChange={handleInputChange('description')}
                  onBlur={handleBlur('description')}
                  placeholder="Enter club description"
                  className="min-h-[80px] w-full rounded-xl border-0 bg-input px-3.5 py-2.5 text-sm font-medium tracking-tight placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:bg-background focus-visible:shadow-sm transition-all duration-200"
                />
              </FormField>

              <div className="space-y-2">
                <AccentColorPicker
                  value={data.accentColor || null}
                  onChange={color => form?.setValue('accentColor', color ?? '')}
                />
              </div>
            </CardContent>
          </Card>

          <ClubNumbersCard numbers={numbers} />

          {/*
            Club-wide default withdrawal refund policy (shows can override).
            Edit only: the card reads and writes the club row directly, and a
            refund policy is not something to answer while creating a club —
            least of all mid-wizard, where the club exists only to hang a show
            on (MYK9-454).
          */}
          {mode === 'edit' && (
            <WithdrawalPolicyCard scope="club" entityId={clubId} onDirtyChange={drafts.setPolicy} />
          )}
        </TabsContent>

        {/* Contact Information Tab */}
        <TabsContent
          value="contact"
          className="space-y-6 animate-in slide-in-from-bottom-2 duration-300 ease-out"
        >
          <ClubContactCard {...fieldHandlers} data={data} form={form} />
        </TabsContent>

        {/* Premium Templates Tab */}
        <TabsContent
          value="premium"
          keepMounted={premiumVisited}
          className="animate-in slide-in-from-bottom-2 duration-300 ease-out"
        >
          {mode === 'create' ? (
            // Templates hang off a club row, which does not exist yet.
            <p className="rounded-xl border border-border/30 bg-muted/30 p-4 text-sm text-muted-foreground">
              Premium templates are optional. You can set them up from the club's Premium tab once
              it has been created.
            </p>
          ) : (
            <PremiumTabSections
              clubId={clubId}
              // A new template closes the panel, which must not take other unsaved work with it.
              onClose={
                hasChanges || drafts.policy || drafts.venue || numbers.dirty ? undefined : onClose
              }
              venuesFirst={openOnVenues}
              drafts={drafts}
            />
          )}
        </TabsContent>
      </Tabs>

      {/* Club Photo Dialog */}
      <ClubPhotoDialog
        open={isPhotoModalOpen}
        onOpenChange={setIsPhotoModalOpen}
        previewImage={previewImage}
        currentPhoto={data.logo || ''}
        isDragging={isDragging}
        onDrop={handleDrop}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onFileInput={handleFileInput}
        onCancel={() => {
          setIsPhotoModalOpen(false);
          setPreviewImage(null);
        }}
        onSave={handlePhotoSave}
      />
    </div>
  );
};

// Main component. The session is keyed on a counter bumped only on the
// closed -> open edge, so every open starts on Basic Info with no pending focus
// (callers keep this mounted while closed, and the tab state is lifted out of
// the tab content, MYK9-891) while closing does NOT remount, which would cut
// the panel's exit transition.
export const ClubEditPanel: React.FC<ClubEditPanelProps> = props => {
  const [prevOpen, setPrevOpen] = useState(props.open);
  const [session, setSession] = useState(0);
  if (props.open !== prevOpen) {
    setPrevOpen(props.open);
    if (props.open) setSession(current => current + 1);
  }
  return <ClubEditPanelSession key={session} {...props} />;
};

const ClubEditPanelSession: React.FC<ClubEditPanelProps> = ({
  open,
  onClose,
  clubId,
  clubName,
  initialClubData,
  onSave,
  enableAutoSave = false,
  mode = 'edit',
  onDelete,
  openOnVenues = false,
}) => {
  // A failed save moves to the tab holding the first invalid field (MYK9-891).
  const { activeTab, setActiveTab, handleValidationFail } =
    usePanelValidationNavigation<ClubTabValue>(
      openOnVenues ? 'premium' : 'basic',
      locateInvalidField
    );

  // Convert club data to form data
  const initialFormData = useMemo(() => clubToFormData(initialClubData), [initialClubData]);

  const { numbers, schema, handleSave, handleDataChange } = useClubPanelSave({
    clubId,
    mode,
    onSave,
    setActiveTab,
  });

  const drafts = useClubSectionDrafts();

  return (
    <EditPanelWrapper<ClubEditFormData>
      open={open}
      onClose={onClose}
      title={mode === 'create' ? 'Add Club' : 'Edit Club'}
      subtitle={
        mode === 'create'
          ? 'Fill in the details for your new club'
          : `Editing profile for ${clubName}`
      }
      size="xl"
      initialData={initialFormData}
      onSave={handleSave}
      schema={schema}
      onDataChange={handleDataChange}
      enableAutoSave={enableAutoSave}
      forceHasChanges={numbers.dirty}
      hasUntrackedInput={numbers.dirty || drafts.any}
      {...(drafts.saveBlockedReason && { saveBlockedReason: drafts.saveBlockedReason })}
      saveLabel={mode === 'create' ? 'Add Club' : 'Save Changes'}
      cancelLabel="Cancel"
      onDelete={mode === 'edit' ? onDelete : undefined}
      successMessage={data => {
        const name = data.name || clubName;
        return mode === 'create' ? addedMessage(name, 'Club') : savedMessage(name, 'Club');
      }}
      onValidationFail={handleValidationFail}
      steps={{
        mode,
        tabs: CLUB_TAB_ORDER.map(value => ({ value, label: CLUB_TAB_LABEL[value] })),
        activeTab,
        onTabChange: tab => setActiveTab(tab as ClubTabValue),
        locate: locateInvalidField,
      }}
    >
      <ClubEditForm
        clubId={clubId}
        mode={mode}
        onClose={onClose}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        numbers={numbers}
        openOnVenues={openOnVenues}
        drafts={drafts}
      />
    </EditPanelWrapper>
  );
};

export default ClubEditPanel;
