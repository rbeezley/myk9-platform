import { useEffect } from 'react';
import { logger } from '@/services/LoggingService';

interface EditPanelAutoSaveOptions<T> {
  enabled: boolean;
  data: T;
  hasChanges: boolean;
  isValid: boolean;
  interval: number;
  onAutoSave: ((data: T) => Promise<void> | void) | undefined;
  setIsLoading: (loading: boolean) => void;
}

/** Saves a valid, changed form on its own after `interval` of quiet. */
export function useEditPanelAutoSave<T>({
  enabled,
  data,
  hasChanges,
  isValid,
  interval,
  onAutoSave,
  setIsLoading,
}: EditPanelAutoSaveOptions<T>) {
  useEffect(() => {
    if (!enabled || !hasChanges || !isValid || !onAutoSave) return;

    const autoSaveTimer = setTimeout(async () => {
      try {
        setIsLoading(true);
        await onAutoSave(data);
        logger.debug('Auto-saved successfully', 'components', {});
      } catch (error) {
        logger.error('Auto-save failed:', 'components', {}, error as Error);
      } finally {
        setIsLoading(false);
      }
    }, interval);

    return () => clearTimeout(autoSaveTimer);
  }, [data, hasChanges, isValid, enabled, interval, onAutoSave, setIsLoading]);
}
