/**
 * MYK9-3064: the club waivers a show requires, and recording an exhibitor's acceptance.
 *
 * The exhibitor ticks one box per waiver, and that one box covers every dog in the entry, so a
 * tick belongs to the exact version she read AND the exact set of dogs it named. Adding or
 * removing a dog, or the club publishing a new version, clears it (the key no longer matches).
 *
 * The acceptance is recorded right before anything is filed or paid. The server records only
 * the waiver's CURRENT version for an online acceptance: when the club changed it after the
 * exhibitor read it, the call is refused with `waiver_changed` and nothing is recorded, so an
 * acceptance is never attributed to text she did not see (Richard, 2026-12-15).
 */
import { supabase } from '@/services/database/supabaseClient';
import { PlainEntryError } from '@/features/registration/entrySubmitErrorCopy';
import { WAIVER_CHANGED_CODE, WAIVER_NOT_REQUIRED_CODE } from './waiverCodes';

export interface ShowWaiver {
  waiverId: string;
  versionId: string;
  version: number;
  title: string;
  body: string;
}

/** The show's list of waivers changed (one added or removed) since the exhibitor read it. */
export const WAIVER_LIST_CHANGED_MESSAGE =
  'The club changed the waivers for this show while you were entering. Nothing was entered or charged. Read the waivers shown now and tick each box again.';

/** True when the two lists ask for exactly the same waiver versions. */
export function sameWaiverVersions(a: readonly ShowWaiver[], b: readonly ShowWaiver[]): boolean {
  if (a.length !== b.length) return false;
  const ids = new Set(a.map(waiver => waiver.versionId));
  return b.every(waiver => ids.has(waiver.versionId));
}

/** Submit while offline: the waiver list cannot be confirmed, so nothing is filed. */
export const WAIVER_CHECK_OFFLINE_MESSAGE =
  'You are offline, so we could not check the club waivers. Nothing was entered or charged. Connect, then submit again.';

export const WAIVER_RECORD_FAILED_MESSAGE =
  'We could not record your waiver acceptance. Nothing was entered or charged. Try again.';

export function waiverChangedMessage(titles: readonly string[]): string {
  const named = titles.length > 0 ? titles.join(', ') : 'a waiver';
  return `The club changed ${named} while you were entering. Nothing was entered or charged. Read the new version and tick the box again.`;
}

/** The tick for this version covering exactly these dogs. */
export function waiverAcceptanceKey(versionId: string, dogIds: readonly string[]): string {
  return `${versionId}|${[...dogIds].sort().join(',')}`;
}

export function allWaiversAccepted(
  waivers: readonly ShowWaiver[],
  dogIds: readonly string[],
  acceptedKeys: ReadonlySet<string>
): boolean {
  return waivers.every(waiver => acceptedKeys.has(waiverAcceptanceKey(waiver.versionId, dogIds)));
}

/** "Biscuit", "Biscuit and Pepper", "Biscuit, Pepper and Rex". */
export function namesForWaiver(names: readonly string[]): string {
  const clean = names.map(name => name.trim()).filter(Boolean);
  if (clean.length === 0) return 'your dog';
  if (clean.length === 1) return clean[0] as string;
  return `${clean.slice(0, -1).join(', ')} and ${clean[clean.length - 1]}`;
}

/** An empty list means the show requires no club waiver; a failure throws. */
export async function fetchShowWaivers(showId: string): Promise<ShowWaiver[]> {
  const { data, error } = await supabase.rpc('get_show_waivers', { p_show_id: showId });
  if (error) throw error;
  return (data ?? []).map(row => ({
    waiverId: row.waiver_id,
    versionId: row.version_id,
    version: row.version,
    title: row.title,
    body: row.body,
  }));
}

/**
 * Record the signed-in exhibitor's acceptance of these versions for these dogs. Throws a
 * `PlainEntryError` worded for her: the club changed a waiver (`onChanged` runs first, so the
 * caller can reload the text), or the acceptance could not be recorded. Retrying is safe: the
 * server adds no second row for the same dog, version and person.
 */
export async function recordOwnWaiverAcceptances(input: {
  showId: string;
  dogIds: readonly string[];
  waivers: readonly ShowWaiver[];
  onChanged?: () => void;
}): Promise<void> {
  if (input.waivers.length === 0 || input.dogIds.length === 0) return;
  const { error } = await supabase.rpc('record_waiver_acceptances', {
    p_show_id: input.showId,
    p_dog_ids: [...input.dogIds],
    p_waiver_version_ids: input.waivers.map(waiver => waiver.versionId),
    p_method: 'online',
  });
  if (!error) return;
  if (error.hint === WAIVER_CHANGED_CODE) {
    input.onChanged?.();
    throw new PlainEntryError(waiverChangedMessage(input.waivers.map(waiver => waiver.title)));
  }
  if (error.hint === WAIVER_NOT_REQUIRED_CODE) {
    input.onChanged?.();
    throw new PlainEntryError(WAIVER_LIST_CHANGED_MESSAGE);
  }
  console.error('Recording waiver acceptances failed:', error);
  throw new PlainEntryError(WAIVER_RECORD_FAILED_MESSAGE);
}
