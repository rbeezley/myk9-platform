import { vi } from 'vitest';
import type { ReactNode } from 'react';

import { useClassShowDayDraft, type ClassShowDaySettings } from '../useClassShowDayDraft';
import type { ClassShowDayDraftApi } from '../useClassShowDayDraft';
import type {
  FocusedClassModel,
  SecretaryCockpitClass,
  SecretaryCockpitTrial,
} from '../secretaryCockpitTypes';

export const harnessTrial: SecretaryCockpitTrial = {
  id: 'trial-1',
  date: '2026-07-20',
  number: '1',
  order: 0,
};

export const harnessFocused = {
  id: 'class-1',
  name: 'Container Novice',
  lifecycle: { evidence: 'recorded', value: 'not-started' },
  progress: { evidence: 'computed', value: { completed: 0, total: 8 } },
  actualStart: { evidence: 'unknown', value: null },
  actualFinish: { evidence: 'unknown', value: null },
} as unknown as FocusedClassModel;

export const harnessSource = {
  id: 'class-1',
  trialId: 'trial-1',
  scheduledStart: '9:00 AM',
  lifecycle: 'not-started',
} as unknown as SecretaryCockpitClass;

export const assignJudgeAsync = vi.fn(async () => undefined);

export function harnessSettings(
  overrides: {
    focused?: Partial<FocusedClassModel>;
    source?: Partial<SecretaryCockpitClass>;
    classes?: SecretaryCockpitClass[];
  } = {}
): ClassShowDaySettings {
  const sourceClass = { ...harnessSource, ...overrides.source };
  return {
    focused: { ...harnessFocused, ...overrides.focused },
    sourceClass,
    trial: harnessTrial,
    timeZone: 'America/Chicago',
    classes: overrides.classes ?? [sourceClass],
    judges: {
      availableJudges: [
        { id: 'judge-1', name: 'Jane Judge' },
        { id: 'judge-2', name: 'Sam Substitute' },
      ],
      assignJudgeAsync,
    } as unknown as ClassShowDaySettings['judges'],
  };
}

/**
 * Holds a Show day draft the way Edit class does and hands it to `children`, with a Save button
 * standing in for the dialog's Save Changes. `onDraft` lets a test read the draft itself.
 */
export function ShowDayHarness({
  settings,
  children,
  onDraft,
}: {
  settings: ClassShowDaySettings;
  children: (draft: ClassShowDayDraftApi) => ReactNode;
  onDraft?: (draft: ClassShowDayDraftApi) => void;
}) {
  const draft = useClassShowDayDraft('show-1', settings);
  onDraft?.(draft);
  return (
    <>
      {children(draft)}
      <button
        type="button"
        onClick={() =>
          void draft
            .confirm()
            .then(draft.save)
            .catch(() => undefined)
        }
      >
        Save Changes
      </button>
      {draft.statusDialog}
    </>
  );
}
