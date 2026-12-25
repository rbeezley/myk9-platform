import type {
  VisibilitySettings,
  VisibleResultFields,
  VisibilityTiming,
  ClassState,
  VisibilityUserRole,
} from './visibility-types';

/**
 * Determine which result fields should be visible to a specific user.
 *
 * Judges and admins ALWAYS see all fields (bypass all restrictions).
 * All other roles are subject to configured visibility rules.
 *
 * @param settings - Resolved visibility settings for this class
 * @param classState - Current state of the class
 * @param userRole - Role of the user viewing results
 */
export function getVisibleResultFields(
  settings: VisibilitySettings,
  classState: ClassState,
  userRole: VisibilityUserRole
): VisibleResultFields {
  // Staff bypass all restrictions — they need to see results to manage them
  if (userRole === 'judge' || userRole === 'admin' || userRole === 'secretary') {
    return {
      showPlacement: true,
      showQualification: true,
      showTime: true,
      showFaults: true,
    };
  }

  return {
    showPlacement: shouldShowField(settings.placement, classState),
    showQualification: shouldShowField(settings.qualification, classState),
    showTime: shouldShowField(settings.time, classState),
    showFaults: shouldShowField(settings.faults, classState),
  };
}

/**
 * Check if a specific field should be visible based on timing and class state.
 */
function shouldShowField(timing: VisibilityTiming, classState: ClassState): boolean {
  switch (timing) {
    case 'immediate':
      return true;
    case 'class_complete':
      return classState === 'completed' || classState === 'released';
    case 'manual_release':
      return classState === 'released';
    default:
      return false;
  }
}
