import { useState, useCallback, useEffect, useRef } from 'react';
import type { Registration } from '@/types/dog-types';
import type { FormValidation } from '@/hooks/useFormValidation';
import { MAX_FILE_SIZE, ALLOWED_IMAGE_TYPES } from '@/services/imageUploadService';
import type { DogFormData } from './types';
import { shrinkImageFile } from '@/utils/shrinkImage';

interface UseAddDogFormOptions {
  open: boolean;
  form?: FormValidation<DogFormData> | undefined;
  /**
   * Inline Add Dog (MYK9-1081): the registration form is a sub-mode its session
   * owns, so Add / Edit hand the registration to it (undefined for Add) instead
   * of opening this hook's slide-out.
   */
  onOpenRegistration?: ((registration: Registration | undefined) => void) | undefined;
}

const ALLOWED_PHOTO_MIME = new Set<string>(ALLOWED_IMAGE_TYPES);

export function useAddDogForm({ open, form, onOpenRegistration }: UseAddDogFormOptions) {
  // Photo dialog state
  const [isPhotoDialogOpen, setIsPhotoDialogOpen] = useState(false);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [isPhotoDragging, setIsPhotoDragging] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);

  // Registration dialog state
  const [isAddEditRegDialogOpen, setIsAddEditRegDialogOpen] = useState(false);
  const [currentRegToEdit, setCurrentRegToEdit] = useState<Registration | undefined>(undefined);

  // The file behind the preview, uploaded when the dog is saved.
  const pickedFileRef = useRef<File | null>(null);

  // Track active FileReader so we can abort on unmount / re-open
  const activeReaderRef = useRef<FileReader | null>(null);

  // Reset UI state when panel opens (React-recommended "adjust state during render" pattern).
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setIsPhotoDialogOpen(false);
      setPhotoPreview(null);
      setIsPhotoDragging(false);
      setPhotoError(null);
      setIsAddEditRegDialogOpen(false);
      setCurrentRegToEdit(undefined);
    }
  }

  // Abort any in-flight FileReader whenever the panel's open state changes —
  // covers close (prevents setState on a hidden panel) and open (defensive).
  useEffect(() => {
    if (activeReaderRef.current) {
      activeReaderRef.current.abort();
      activeReaderRef.current = null;
    }
  }, [open]);

  // Abort in-flight FileReader on unmount to prevent setState on unmounted component
  useEffect(() => {
    return () => {
      if (activeReaderRef.current) {
        activeReaderRef.current.abort();
        activeReaderRef.current = null;
      }
    };
  }, []);

  const readPhotoFile = useCallback((file: File) => {
    setPhotoError(null);
    if (!ALLOWED_PHOTO_MIME.has(file.type)) {
      setPhotoError('Unsupported file type. Use JPEG, PNG, WebP, or GIF.');
      return;
    }
    if (file.size > MAX_FILE_SIZE) {
      setPhotoError('Photo is too large (max 5 MB).');
      return;
    }
    if (activeReaderRef.current) {
      activeReaderRef.current.abort();
    }
    const reader = new FileReader();
    activeReaderRef.current = reader;
    setPhotoPreview(null);
    reader.onload = ev => {
      if (activeReaderRef.current !== reader) return;
      const result = ev.target?.result;
      if (typeof result === 'string' && result.startsWith('data:image/')) {
        setPhotoPreview(result);
      }
      activeReaderRef.current = null;
    };
    reader.onerror = () => {
      if (activeReaderRef.current !== reader) return;
      setPhotoError('Failed to read the selected photo.');
      activeReaderRef.current = null;
    };
    void shrinkImageFile(file, 'dog').then(photo => {
      // A newer pick, or closing the panel, replaces the ref while this one shrinks.
      if (activeReaderRef.current !== reader) return;
      pickedFileRef.current = photo;
      reader.readAsDataURL(photo);
    });
  }, []);

  // Handle adding/editing a registration — updates form context
  const handleSaveRegistration = useCallback(
    (newReg: Registration) => {
      if (!form) return;
      const current = form.data.registrations;
      const existingIndex = current.findIndex(r => r.id === newReg.id);
      if (existingIndex > -1) {
        const updated = [...current];
        updated[existingIndex] = newReg;
        form.setValue('registrations', updated);
      } else {
        form.setValue('registrations', [...current, newReg]);
      }
      setIsAddEditRegDialogOpen(false);
      setCurrentRegToEdit(undefined);
    },
    [form]
  );

  // Handle removing a registration
  const handleRemoveRegistration = useCallback(
    (id: string) => {
      if (!form) return;
      form.setValue(
        'registrations',
        form.data.registrations.filter(reg => reg.id !== id)
      );
    },
    [form]
  );

  // Photo handling
  const handlePhotoDialogOpen = (isOpen: boolean) => {
    setIsPhotoDialogOpen(isOpen);
    if (!isOpen) {
      setPhotoPreview(null);
      setPhotoError(null);
      if (activeReaderRef.current) {
        activeReaderRef.current.abort();
        activeReaderRef.current = null;
      }
    }
  };

  const handlePhotoDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsPhotoDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) readPhotoFile(file);
  };

  const handlePhotoFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) readPhotoFile(file);
    // Reset input so selecting the same file twice re-triggers onChange
    e.target.value = '';
  };

  const handlePhotoSave = (preview: string | null) => {
    // A pick still shrinking must not land in the closed dialog.
    activeReaderRef.current = null;
    if (preview && form && pickedFileRef.current) {
      form.setValue('pendingPhoto', { file: pickedFileRef.current, previewUrl: preview });
    }
    setIsPhotoDialogOpen(false);
    setPhotoPreview(null);
    setPhotoError(null);
  };

  const openAddRegistration = useCallback(() => {
    if (onOpenRegistration) return onOpenRegistration(undefined);
    setCurrentRegToEdit(undefined);
    setIsAddEditRegDialogOpen(true);
  }, [onOpenRegistration]);

  const openEditRegistration = useCallback(
    (reg: Registration) => {
      if (onOpenRegistration) return onOpenRegistration(reg);
      setCurrentRegToEdit(reg);
      setIsAddEditRegDialogOpen(true);
    },
    [onOpenRegistration]
  );

  return {
    // Photo state
    isPhotoDialogOpen,
    photoPreview,
    isPhotoDragging,
    setIsPhotoDragging,
    photoError,

    // Registration dialog state
    isAddEditRegDialogOpen,
    setIsAddEditRegDialogOpen,
    currentRegToEdit,

    // Registration handlers
    handleSaveRegistration,
    handleRemoveRegistration,

    // Photo handlers
    handlePhotoDialogOpen,
    handlePhotoDrop,
    handlePhotoFileInput,
    handlePhotoSave,

    // Registration dialog handlers
    openAddRegistration,
    openEditRegistration,
  };
}
