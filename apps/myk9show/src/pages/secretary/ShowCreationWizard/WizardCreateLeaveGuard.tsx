import { useEffect, useMemo } from 'react';
import { UnsavedChangesRouteGuard } from '@/components/navigation/UnsavedChangesRouteGuard';
import type { SelfNavigationRef } from '@/components/navigation/UnsavedChangesRouteGuard';

interface WizardCreateLeaveGuardProps {
  /** `hasUnsavedCreateWork(...)`. */
  hasUnsavedWork: boolean;
  selfNavigationRef: SelfNavigationRef;
}

/**
 * INTENT: a secretary who has filled in most of a new show must never lose it by one stray
 * click on the sidebar. In-app navigation (sidebar, links, Back) gets our dialog; closing or
 * reloading the tab gets the browser's own prompt, whose text cannot be customised. The draft
 * is also kept on this device, and the dialog says so truthfully rather than claiming
 * the work is lost.
 */
export function WizardCreateLeaveGuard({
  hasUnsavedWork,
  selfNavigationRef,
}: WizardCreateLeaveGuardProps) {
  const dialog = useMemo(
    () => ({
      title: 'Leave without finishing this show?',
      description:
        'This show is not created yet. We keep what you have entered on this device, and Add Show offers it back as "Picking up where you left off". If you clear your browser data first, it is gone.',
      stayLabel: 'Keep working',
      leaveLabel: 'Leave for now',
    }),
    []
  );

  useEffect(() => {
    if (!hasUnsavedWork) return;
    const warn = (event: BeforeUnloadEvent) => {
      if (selfNavigationRef.current > 0) return;
      event.preventDefault();
      // Legacy browsers only show the prompt when returnValue is set.
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasUnsavedWork, selfNavigationRef]);

  return (
    <UnsavedChangesRouteGuard
      isDirty={hasUnsavedWork}
      subject="this show"
      selfNavigationRef={selfNavigationRef}
      dialog={dialog}
      pathScoped
    />
  );
}
