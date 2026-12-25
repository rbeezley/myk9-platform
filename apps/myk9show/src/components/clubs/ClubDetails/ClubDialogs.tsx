import React from 'react';
import { Club } from '@/types/club-types';
import { ClubEditPanel } from '@/components/panels/edit/ClubEditPanel';
import ClubPhotoDialog from '../ClubPhotoDialog';
import { clubDeleteDetail } from '@/features/delete';

interface ClubDialogsProps {
  club: Club;
  // Edit panel
  showEditPanel: boolean;
  openOnVenues?: boolean;
  onCloseEditPanel: () => void;
  onSaveEdit: (formData: Partial<Club>) => Promise<void>;
  // Photo dialog
  showPhotoDialog: boolean;
  onPhotoDialogChange: (open: boolean) => void;
  previewImage: string | null;
  isDragging: boolean;
  onPhotoDrop: (e: React.DragEvent) => void;
  onPhotoDragOver: (e: React.DragEvent) => void;
  onPhotoDragLeave: (e: React.DragEvent) => void;
  onPhotoFileInput: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onPhotoCancel: () => void;
  onPhotoSave: (savedImage: string | null) => Promise<void>;
  /**
   * Whether the viewer may delete this club (site admin: `computeClubPermissions`,
   * the same rule as `soft_delete_club`). The shared dialog is opened from the Edit
   * panel's footer.
   */
  canDeleteClub: boolean;
  /** After the shared dialog deleted the club. */
  onClubDeleted: () => void;
}

export const ClubDialogs: React.FC<ClubDialogsProps> = ({
  club,
  showEditPanel,
  openOnVenues = false,
  onCloseEditPanel,
  onSaveEdit,
  showPhotoDialog,
  onPhotoDialogChange,
  previewImage,
  isDragging,
  onPhotoDrop,
  onPhotoDragOver,
  onPhotoDragLeave,
  onPhotoFileInput,
  onPhotoCancel,
  onPhotoSave,
  canDeleteClub,
  onClubDeleted,
}) => {
  return (
    <>
      {/* Edit Club Panel */}
      <ClubEditPanel
        open={showEditPanel}
        openOnVenues={openOnVenues}
        onClose={onCloseEditPanel}
        clubId={club.id}
        clubName={club.name}
        initialClubData={club}
        onSave={onSaveEdit}
        onDelete={
          canDeleteClub
            ? {
                kind: 'club',
                objectLabel: 'club',
                targets: [{ id: club.id, name: club.name, detail: clubDeleteDetail(club) }],
                onDeleted: onClubDeleted,
              }
            : undefined
        }
      />

      {/* Club Photo Dialog */}
      <ClubPhotoDialog
        open={showPhotoDialog}
        onOpenChange={onPhotoDialogChange}
        previewImage={previewImage}
        currentPhoto={club.logo}
        isDragging={isDragging}
        onDrop={onPhotoDrop}
        onDragOver={onPhotoDragOver}
        onDragLeave={onPhotoDragLeave}
        onFileInput={onPhotoFileInput}
        onCancel={onPhotoCancel}
        onSave={onPhotoSave}
      />
    </>
  );
};
