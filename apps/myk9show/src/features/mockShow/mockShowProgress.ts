import { supabase } from '@/lib/supabase';
import type { Json } from '@/types/supabase';

/**
 * Ticks and minutes for the mock show sheet.
 *
 * Kept in the tester's own `user_preferences` row (RLS: auth_user_id = auth.uid()),
 * category `data`. The category merge in `merge_user_preferences` replaces a key
 * whole, so every step tick is its own key (`mockStep1_3`, and `mockStepb_2` for the before-you-start list) and each task's minutes
 * are their own key (`mockTask3`): two devices saving different steps or tasks never
 * overwrite each other. No new table.
 */
export interface MockTaskMinutes {
  /** Minutes the task took in myK9Show. */
  minutes: number | null;
  /** Minutes the same job takes in her Access program, roughly. */
  accessMinutes: number | null;
}

export interface MockShowProgress {
  minutes: Record<number, MockTaskMinutes>;
  /** Step id ("1.3") to ticked. A step that was never ticked is absent. */
  steps: Record<string, boolean>;
}

const APP_ID = 'myk9show';
export const EMPTY_TASK_MINUTES: MockTaskMinutes = { minutes: null, accessMinutes: null };
export const EMPTY_MOCK_SHOW_PROGRESS: MockShowProgress = { minutes: {}, steps: {} };

export const taskKey = (number: number) => `mockTask${number}`;
export const stepKey = (stepId: string) => `mockStep${stepId.replace('.', '_')}`;

const asMinutes = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;

function readMinutes(value: unknown): MockTaskMinutes {
  if (!value || typeof value !== 'object') return EMPTY_TASK_MINUTES;
  const { minutes, accessMinutes } = value as Record<string, unknown>;
  return { minutes: asMinutes(minutes), accessMinutes: asMinutes(accessMinutes) };
}

export async function loadMockShowProgress(userId: string): Promise<MockShowProgress> {
  const { data, error } = await supabase
    .from('user_preferences')
    .select('preferences')
    .eq('user_id', userId)
    .eq('app', APP_ID)
    .maybeSingle();
  if (error) throw new Error(error.message);

  const prefs = (data?.preferences ?? {}) as { data?: Record<string, unknown> };
  const progress: MockShowProgress = { minutes: {}, steps: {} };
  for (const key of Object.keys(prefs.data ?? {})) {
    const value = prefs.data?.[key];
    const task = /^mockTask(\d+)$/.exec(key);
    if (task) progress.minutes[Number(task[1])] = readMinutes(value);
    const step = /^mockStep([a-z0-9]+_\d+)$/.exec(key);
    if (step && value === true) progress.steps[step[1]!.replace('_', '.')] = true;
  }
  return progress;
}

async function mergePatch(userId: string, patch: { [key: string]: Json }): Promise<void> {
  const { error } = await supabase.rpc('merge_user_preferences', {
    p_user_id: userId,
    p_app: APP_ID,
    p_category: 'data',
    p_patch: patch,
  });
  if (error) throw new Error(error.message);
}

export function saveMockTaskMinutes(
  userId: string,
  number: number,
  minutes: MockTaskMinutes
): Promise<void> {
  return mergePatch(userId, {
    [taskKey(number)]: { minutes: minutes.minutes, accessMinutes: minutes.accessMinutes },
  });
}

export function saveMockStepTick(userId: string, stepId: string, ticked: boolean): Promise<void> {
  return mergePatch(userId, { [stepKey(stepId)]: ticked });
}
