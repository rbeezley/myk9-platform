import { limitTextToSave } from '../trialEntryLimitText';

/** What a limit box accepts while typing: a whole number from 1 to 99999, or nothing. */
export const isLimitText = (text: string) => /^(?:[1-9]\d{0,4})?$/.test(text);

/** The typed boxes that differ from what is stored, as `[id, limit]`. */
export function changedLimits(
  drafts: ReadonlyMap<string, string>,
  stored: ReadonlyMap<string, number | null>
): Array<[string, number | null]> {
  return [...drafts]
    .filter(([id]) => stored.has(id))
    .map(([id, text]): [string, number | null] => [id, limitTextToSave(text)])
    .filter(([id, value]) => value !== (stored.get(id) || null));
}
