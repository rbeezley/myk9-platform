import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { START_NEW_EXHIBITOR, START_PARAM } from '@/pages/RegistrationWizardPage.routes';

/**
 * The Dog step's "Exhibitor & Dog(s)" panel state. "Add another entry" on the staff receipt
 * arrives with `start=new-exhibitor` (MYK9-3326): the panel opens on the new-person form once
 * the viewer may create people, and the parameter is dropped so Back or a reload does not
 * reopen it. Searching for an existing person or dog stays one click away (close the panel).
 */
export function useOpenQuickCreateOnArrival(canCreateNew: boolean) {
  const [open, setOpen] = useState(false);
  const [arrivalHandled, setArrivalHandled] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const startOnNewExhibitor = searchParams.get(START_PARAM) === START_NEW_EXHIBITOR;

  // Opened during render, not in an effect, so the panel is up on the first paint.
  if (startOnNewExhibitor && canCreateNew && !arrivalHandled) {
    setArrivalHandled(true);
    setOpen(true);
  }

  useEffect(() => {
    if (!arrivalHandled || !startOnNewExhibitor) return;
    setSearchParams(
      prev => {
        const next = new URLSearchParams(prev);
        next.delete(START_PARAM);
        return next;
      },
      { replace: true }
    );
  }, [arrivalHandled, startOnNewExhibitor, setSearchParams]);

  return [open, setOpen] as const;
}
