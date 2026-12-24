/**
 * MYK9-3064: the club waivers a show requires, and recording an exhibitor's acceptance.
 *
 * The exhibitor signs once per checkout by typing her full name (Richard, 2026-12-15), and that
 * one signature covers every waiver shown and every dog in the entry. So a signature belongs to
 * the exact versions she read AND the exact set of dogs named: a change to either clears it.
 *
 * The acceptance is recorded right before anything is filed or paid. The server records only
 * the waiver's CURRENT version for an online acceptance: when the club changed it after the
 * exhibitor read it, the call is refused with `waiver_changed` and nothing is recorded, so an
 * acceptance is never attributed to text she did not see (Richard, 2026-12-15).
 */
import { isTransportFailure } from '@/lib/serverReachability';
import { timeoutSignal } from '@/lib/abortSignals';
import { supabase } from '@/services/database/supabaseClient';
import { RECORD_WAIVER_ACCEPTANCES_RPC } from '@/services/replication/paperWaiverRpc';
import { PlainEntryError } from '@/features/registration/entrySubmitErrorCopy';
import {
  WAIVER_CHANGED_CODE,
  WAIVER_NAME_MISSING_CODE,
  WAIVER_NOT_REQUIRED_CODE,
} from './waiverCodes';

export interface ShowWaiver {
  waiverId: string;
  versionId: string;
  version: number;
  title: string;
  body: string;
}

/** The show's list of waivers changed (one added or removed) since the exhibitor read it. */
export const WAIVER_LIST_CHANGED_MESSAGE =
  'The club changed the waivers for this show while you were entering. Nothing was entered or charged. Read the waivers shown now and type your name again.';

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

/** Staff keying a paper entry offline at a waiver show whose waivers this device cannot show or save. */
export const PAPER_WAIVER_OFFLINE_MESSAGE =
  'This show needs club waivers, and this device cannot record them offline. Nothing was entered. Connect, then submit again.';

/** The show's list changed while staff were keying a paper entry. */
export const PAPER_WAIVER_LIST_CHANGED_MESSAGE =
  'The club changed the waivers for this show while you were keying this entry. Nothing was entered. Check the waivers shown now and tick them again.';

export const PAPER_WAIVER_RECORD_FAILED_MESSAGE =
  'We could not record the paper waivers. Nothing was entered. Try again.';

export function waiverChangedMessage(titles: readonly string[]): string {
  const named = titles.length > 0 ? titles.join(', ') : 'a waiver';
  return `The club changed ${named} while you were entering. Nothing was entered or charged. Read the new version and type your name again.`;
}

/** What one signature covers: these exact versions for exactly these dogs. */
export function signatureKey(waivers: readonly ShowWaiver[], dogIds: readonly string[]): string {
  const versions = waivers.map(waiver => waiver.versionId).sort();
  return `${versions.join(',')}|${[...dogIds].sort().join(',')}`;
}

/** The name as the server stores it: trimmed, inner runs of spaces collapsed. */
export function normalizeSignedName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

/** The server accepts 2 to 200 characters after normalizing. */
export function isSignedNameValid(name: string): boolean {
  const length = normalizeSignedName(name).length;
  return length >= 2 && length <= 200;
}

/** "Grounds rules", "Grounds rules and Liability", "A, B and C". */
export function joinTitles(waivers: readonly ShowWaiver[]): string {
  return namesForWaiver(waivers.map(waiver => waiver.title));
}

/** "Biscuit", "Biscuit and Pepper", "Biscuit, Pepper and Rex". */
export function namesForWaiver(names: readonly string[]): string {
  const clean = names.map(name => name.trim()).filter(Boolean);
  if (clean.length === 0) return 'your dog';
  if (clean.length === 1) return clean[0] as string;
  return `${clean.slice(0, -1).join(', ')} and ${clean[clean.length - 1]}`;
}

/** An empty list means the show requires no club waiver; a failure throws. */
export async function fetchShowWaivers(
  showId: string,
  signal?: AbortSignal
): Promise<ShowWaiver[]> {
  const request = supabase.rpc('get_show_waivers', { p_show_id: showId });
  const { data, error } = await (signal ? request.abortSignal(signal) : request);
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
 * server adds no second row for the same dog, version, person and typed name.
 */
export async function recordOwnWaiverAcceptances(input: {
  showId: string;
  dogIds: readonly string[];
  waivers: readonly ShowWaiver[];
  /** The full name she typed as her signature. */
  signedName: string;
  onChanged?: () => void;
}): Promise<void> {
  if (input.waivers.length === 0 || input.dogIds.length === 0) return;
  const { error } = await supabase.rpc(RECORD_WAIVER_ACCEPTANCES_RPC, {
    p_show_id: input.showId,
    p_dog_ids: [...input.dogIds],
    p_waiver_version_ids: input.waivers.map(waiver => waiver.versionId),
    p_method: 'online',
    p_signed_name: normalizeSignedName(input.signedName),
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
  if (error.hint === WAIVER_NAME_MISSING_CODE && error.message) {
    throw new PlainEntryError(error.message);
  }
  console.error('Recording waiver acceptances failed:', error);
  throw new PlainEntryError(WAIVER_RECORD_FAILED_MESSAGE);
}

/** The paper record got no answer at all, so a desk that can file offline may save it instead. */
export class PaperWaiverUnreachableError extends PlainEntryError {}

/** How long the paper record waits before the server counts as unreachable. */
export const PAPER_WAIVER_RECORD_DEADLINE_MS = 8_000;

/** The one server call for paper waivers, sent at once or queued for later (MYK9-3109). */
export function paperWaiverRpcArgs(input: {
  showId: string;
  dogIds: readonly string[];
  waiverVersionIds: readonly string[];
  signerPersonId: string;
}) {
  return {
    p_show_id: input.showId,
    p_dog_ids: [...input.dogIds],
    p_waiver_version_ids: [...input.waiverVersionIds],
    p_method: 'paper',
    p_signer_person_id: input.signerPersonId,
  };
}

/**
 * Record that staff hold the owner's signed paper copy of these versions for these dogs. The
 * signer is the dogs' owner; the server records the staff member as the recorder. Retrying is
 * safe: the server adds no second row for the same dog, version, signer and recorder.
 */
export async function recordPaperWaiverAcceptances(input: {
  showId: string;
  dogIds: readonly string[];
  waivers: readonly ShowWaiver[];
  signerPersonId: string;
  onChanged?: () => void;
}): Promise<void> {
  if (input.waivers.length === 0 || input.dogIds.length === 0) return;
  const { error, status } = await supabase
    .rpc(
      RECORD_WAIVER_ACCEPTANCES_RPC,
      paperWaiverRpcArgs({
        ...input,
        waiverVersionIds: input.waivers.map(waiver => waiver.versionId),
      })
    )
    .abortSignal(timeoutSignal(PAPER_WAIVER_RECORD_DEADLINE_MS));
  if (!error) return;
  if (isTransportFailure({ status })) {
    throw new PaperWaiverUnreachableError(PAPER_WAIVER_RECORD_FAILED_MESSAGE);
  }
  if (error.hint === WAIVER_NOT_REQUIRED_CODE) {
    input.onChanged?.();
    throw new PlainEntryError(PAPER_WAIVER_LIST_CHANGED_MESSAGE);
  }
  console.error('Recording paper waivers failed:', error);
  throw new PlainEntryError(PAPER_WAIVER_RECORD_FAILED_MESSAGE);
}
