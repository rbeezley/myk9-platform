import type { VisibilityPreset, VisibilitySettings } from './visibility-types';

/** Field timings for each preset */
export const PRESET_CONFIGS: Record<
  VisibilityPreset,
  Omit<VisibilitySettings, 'inheritedFrom' | 'preset'>
> = {
  open: {
    placement: 'class_complete',
    qualification: 'immediate',
    time: 'immediate',
    faults: 'immediate',
  },
  standard: {
    placement: 'class_complete',
    qualification: 'immediate',
    time: 'class_complete',
    faults: 'class_complete',
  },
  review: {
    placement: 'manual_release',
    qualification: 'manual_release',
    time: 'manual_release',
    faults: 'manual_release',
  },
};

/**
 * Convert a preset name to a complete VisibilitySettings object.
 *
 * @param preset - Preset name
 * @param source - Where the preset is applied (show/trial/class)
 */
export function resolvePreset(
  preset: VisibilityPreset,
  source: 'show' | 'trial' | 'class'
): VisibilitySettings {
  return {
    ...PRESET_CONFIGS[preset],
    inheritedFrom: source,
    preset,
  };
}
