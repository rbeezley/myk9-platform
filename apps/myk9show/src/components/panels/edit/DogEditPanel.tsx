import React, { useState, useCallback, useMemo, createContext } from 'react';
import { EditPanelWrapper } from './EditPanelWrapper';
import { savedMessage } from './panelSaveErrors';
import { useEditPanel } from './useEditPanel';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { Dog, FileText, Heart, MoreHorizontal } from 'lucide-react';
import PhotoDialog from '@/components/common/PhotoDialog';
import type { DogEditContextType, DogEditPanelProps, DogFormData } from './DogEditPanel.types';
import { dogToFormData, formDataToDog, dogFormSchema, isAdminRole } from './DogEditPanel.helpers';
import { BasicInfoTab, RegistrationsTab, HealthRecordsTab } from './DogEditPanel.sections';
import { usePanelValidationNavigation } from './usePanelValidationNavigation';
import { locateDogField, type DogTabValue } from './DogEditPanel.validationTab';
import { useCanChangeDogOwner } from '@/hooks/queries/useCanEditDog';
import { UserRole } from './DogEditPanel.types';
import { usePendingPhotoPick } from '@/hooks/usePhotoPick';
import { uploadDogPhoto } from '@/services/imageUploadService';
import { resolvePhotoChange, warnPhotoNotSaved } from './formPhoto';

// eslint-disable-next-line react-refresh/only-export-components
export const DogEditContext = createContext<DogEditContextType>({ isAdmin: false, people: [] });

// Form content component
const DogEditForm: React.FC<{
  activeTab: DogTabValue;
  onTabChange: (tab: DogTabValue) => void;
}> = ({ activeTab, onTabChange }) => {
  const { data, updateData } = useEditPanel<DogFormData>();

  // Photo dialog state
  const [isPhotoModalOpen, setIsPhotoModalOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  // Handle input changes
  const handleInputChange = useCallback(
    (field: keyof DogFormData) =>
      (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
        updateData({ [field]: e.target.value });
      },
    [updateData]
  );

  // Handle select changes
  const handleSelectChange = useCallback(
    (field: keyof DogFormData) => (value: string) => {
      updateData({ [field]: value });
    },
    [updateData]
  );

  // Shared by drag & drop and the file input
  const { pick, clearPick, handleFileUpload } = usePendingPhotoPick('dog', isPhotoModalOpen);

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

  const handlePhotoSave = useCallback(() => {
    if (pick) updateData({ pendingPhoto: pick });
    setIsPhotoModalOpen(false);
    clearPick();
  }, [updateData, pick, clearPick]);

  return (
    <div className="space-y-6 p-6">
      <Tabs
        value={activeTab}
        onValueChange={value => onTabChange(value as DogTabValue)}
        className="w-full"
      >
        <TabsList className="grid w-full grid-cols-2 bg-transparent bg-gradient-to-r from-muted/50 to-muted/30 border border-border/30 rounded-xl p-1 transition-all duration-300 ease-out">
          <TabsTrigger value="basic" className="gap-2 rounded-lg transition-all duration-300">
            <Dog className="h-4 w-4" />
            Basic Info
          </TabsTrigger>
          <TabsTrigger value="more" className="gap-2 rounded-lg transition-all duration-300">
            <MoreHorizontal className="h-4 w-4" />
            More for this dog
          </TabsTrigger>
        </TabsList>

        {/* Basic Information Tab */}
        <TabsContent
          value="basic"
          className="space-y-6 animate-in slide-in-from-bottom-2 duration-300 ease-out"
        >
          <BasicInfoTab
            handleInputChange={handleInputChange}
            handleSelectChange={handleSelectChange}
            onOpenPhotoModal={() => setIsPhotoModalOpen(true)}
          />
        </TabsContent>

        {/* More for this dog: registrations + health, collapsed behind one area */}
        <TabsContent
          value="more"
          className="space-y-4 animate-in slide-in-from-bottom-2 duration-300 ease-out"
        >
          <Accordion type="single" collapsible defaultValue={['registrations']}>
            <AccordionItem value="registrations">
              <AccordionTrigger className="gap-2">
                <span className="flex items-center gap-2">
                  <FileText className="h-4 w-4" />
                  Registrations
                </span>
              </AccordionTrigger>
              <AccordionContent>
                <RegistrationsTab />
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="health">
              <AccordionTrigger className="gap-2">
                <span className="flex items-center gap-2">
                  <Heart className="h-4 w-4" />
                  Health
                </span>
              </AccordionTrigger>
              <AccordionContent>
                <HealthRecordsTab />
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        </TabsContent>
      </Tabs>

      {/* Photo Dialog */}
      <PhotoDialog
        open={isPhotoModalOpen}
        onOpenChange={setIsPhotoModalOpen}
        previewImage={pick?.previewUrl ?? null}
        currentPhoto={data.pendingPhoto?.previewUrl || data.imageUrl || ''}
        isDragging={isDragging}
        onDrop={handleDrop}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onFileInput={handleFileInput}
        onCancel={() => {
          setIsPhotoModalOpen(false);
          clearPick();
        }}
        onSave={handlePhotoSave}
        title="Change Dog Photo"
        previewAlt={data.callName || 'Dog Photo'}
      />
    </div>
  );
};

// Main component
export const DogEditPanel: React.FC<DogEditPanelProps> = ({
  open,
  onClose,
  dogId,
  dogName,
  initialDogData,
  onSave,
  enableAutoSave = false,
  userRole,
  people = [],
  dogStatus,
  dogDeceasedDate,
  onChangeStatus,
  onDelete,
  variant,
  closeRequestRef,
  registrationEditing,
}) => {
  // A failed Save moves to the tab holding the first invalid field (MYK9-931).
  const { activeTab, setActiveTab, handleValidationFail } =
    usePanelValidationNavigation<DogTabValue>('basic', locateDogField, open);

  // Convert dog data to form data
  const initialFormData = useMemo(() => dogToFormData(initialDogData), [initialDogData]);

  // Determine if user can edit owner
  const isAdmin = isAdminRole(userRole);
  // MYK9-1158: staff may edit an account holder's dog yet not re-own it. Site admins always may.
  const canChangeOwner = useCanChangeDogOwner(dogId, !isAdmin || userRole === UserRole.SITE_ADMIN);

  // Context value for passing to form components
  const contextValue = useMemo(
    () => ({
      isAdmin,
      canChangeOwner,
      people,
      dogStatus,
      dogDeceasedDate,
      onChangeStatus,
      registrationEditing,
      // The form keeps the registrations it opened with while it holds edits, so the
      // read-only list reads the dog's own once one can be corrected from here.
      savedRegistrations: registrationEditing
        ? (initialDogData.registrations as DogFormData['registrations'] | undefined)
        : undefined,
    }),
    [
      isAdmin,
      canChangeOwner,
      people,
      dogStatus,
      dogDeceasedDate,
      onChangeStatus,
      registrationEditing,
      initialDogData.registrations,
    ]
  );

  // Handle save
  const handleSave = useCallback(
    async (formData: DogFormData) => {
      if (!onSave) return;
      const photo = await resolvePhotoChange({
        pending: formData.pendingPhoto,
        current: formData.imageUrl,
        initial: initialFormData.imageUrl,
        upload: file => uploadDogPhoto(dogId, file),
      });
      const dogData = formDataToDog(formData);
      delete dogData.imageUrl;
      // Read-only here: the opening copy could undo a newer correction (MYK9-3569).
      delete dogData.registrations;
      await onSave(photo.url === undefined ? dogData : { ...dogData, imageUrl: photo.url });
      if (photo.failed) warnPhotoNotSaved('dog');
    },
    [onSave, dogId, initialFormData.imageUrl]
  );

  return (
    <DogEditContext.Provider value={contextValue}>
      <EditPanelWrapper<DogFormData>
        open={open}
        onClose={onClose}
        title="Edit Dog"
        subtitle={`Editing profile for ${dogName}`}
        size="xl"
        initialData={initialFormData}
        onSave={handleSave}
        schema={dogFormSchema}
        enableAutoSave={enableAutoSave}
        saveLabel="Save Changes"
        cancelLabel="Cancel"
        onDelete={onDelete}
        {...(variant ? { variant } : {})}
        {...(closeRequestRef ? { closeRequestRef } : {})}
        successMessage={data => savedMessage(data.callName || dogName)}
        onValidationFail={handleValidationFail}
      >
        <DogEditForm activeTab={activeTab} onTabChange={setActiveTab} />
      </EditPanelWrapper>
    </DogEditContext.Provider>
  );
};

export default DogEditPanel;
