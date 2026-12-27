import { useContext } from 'react';
import { useHasUnsavedFields } from '@/hooks/useUnsavedFields';
import { EditPanelContext } from './useEditPanel';
import { useHasPersonnelDraft } from './usePersonnelDraft';

/**
 * True while Edit show holds anything unsaved: the form, the Officials draft, or a card with its
 * own Save. The links that close the panel wait on it, since they skip the discard prompt
 * (MYK9-3661).
 */
export function useHasUnsavedShowEdits(): boolean {
  // Read the context directly (not useEditPanel) so a section still renders outside a wrapper.
  const formChanges = useContext(EditPanelContext)?.hasChanges ?? false;
  const personnelChanges = useHasPersonnelDraft();
  const fieldChanges = useHasUnsavedFields();
  return formChanges || personnelChanges || fieldChanges;
}
