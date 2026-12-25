import type { User } from '@/types/user-types';
import { uploadProfilePhoto } from '@/services/imageUploadService';
import { resolvePhotoChange } from './formPhoto';
import { formDataToUser } from './UserEditPanel.helpers';
import type { UserFormData } from './UserEditPanel.types';

/**
 * What Edit Person / Add Person hands to its save: a newly chosen photo is uploaded first,
 * and `profileImage` is only present when it really changed (MYK9-3519).
 */
export async function userDataWithPhoto(
  formData: UserFormData,
  baseline: UserFormData | undefined,
  opened: UserFormData
): Promise<{ userData: Partial<User>; photoFailed: boolean }> {
  const photo = await resolvePhotoChange({
    pending: formData.pendingPhoto,
    current: formData.profileImage,
    initial: opened.profileImage,
    upload: uploadProfilePhoto,
  });
  const userData = formDataToUser(formData, baseline);
  delete userData.profileImage;
  if (photo.url !== undefined) userData.profileImage = photo.url;
  return { userData, photoFailed: photo.failed };
}
