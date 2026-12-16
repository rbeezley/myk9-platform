/**
 * MYK9-3064 (part 3b-2): the club waivers on file for one exhibitor's entry, as the show's
 * secretary sees them in Entry Management. Only the show's secretary may read acceptances (not
 * other club admins or staff), so for anyone else the server refuses and the section is not shown.
 *
 * Every acceptance is its own row on the server (per dog, version, method, signer and recorder),
 * and each is listed as its own line.
 */
import { supabase } from '@/lib/supabase';
import { namesForWaiver, type ShowWaiver } from './clubWaivers';
import { escapeHtml } from '@/utils/escapeHtml';

export interface AcceptanceRow {
  acceptanceId: string;
  dogId: string;
  waiverId: string;
  waiverVersionId: string;
  title: string;
  version: number;
  currentVersion: number;
  method: 'online' | 'paper';
  signerPersonId: string;
  signerName: string | null;
  signedName: string | null;
  recordedByName: string | null;
  acceptedAt: string;
}

export const showWaiverAcceptancesKey = (showId: string, dogIds: readonly string[]) =>
  ['shows', showId, 'waiver-acceptances', [...dogIds].sort().join(',')] as const;

/**
 * The copies on file for one entry's dogs. Scoped to those dogs, so a large show never hits the
 * API's row cap and shows copies past it as missing.
 */
export async function fetchShowWaiverAcceptances(
  showId: string,
  dogIds: readonly string[]
): Promise<AcceptanceRow[]> {
  const { data, error } = await supabase.rpc('get_show_waiver_acceptances', {
    p_show_id: showId,
    p_dog_ids: [...dogIds],
  });
  if (error) throw error;
  return (data ?? []).map(row => ({
    acceptanceId: row.acceptance_id,
    dogId: row.dog_id,
    waiverId: row.waiver_id,
    waiverVersionId: row.waiver_version_id,
    title: row.title,
    version: row.version,
    currentVersion: row.current_version,
    method: row.method === 'paper' ? 'paper' : 'online',
    signerPersonId: row.signer_person_id,
    signerName: row.signer_name ?? null,
    signedName: row.signed_name ?? null,
    recordedByName: row.recorded_by_name ?? null,
    acceptedAt: row.accepted_at,
  }));
}

export interface AcceptedText {
  title: string;
  version: number;
  body: string;
}

export async function fetchAcceptedText(acceptanceId: string): Promise<AcceptedText> {
  const { data, error } = await supabase.rpc('get_waiver_acceptance_text', {
    p_acceptance_id: acceptanceId,
  });
  if (error) throw error;
  const text = (data ?? {}) as Partial<AcceptedText>;
  return { title: text.title ?? '', version: Number(text.version ?? 0), body: text.body ?? '' };
}

/** One acceptance of one dog, as a person reads it. */
export interface AcceptanceGroup {
  /** One of its rows, for "View accepted text" (every row holds the same version). */
  first: AcceptanceRow;
  dogNames: string[];
}

export interface WaiverOnFile {
  waiverId: string;
  title: string;
  /** The show requires it now. */
  required: boolean;
  groups: AcceptanceGroup[];
  /** Dogs in this entry with no acceptance of any version of a required waiver. */
  missingDogNames: string[];
}

export interface EntryDog {
  dogId: string;
  dogName: string;
}

/** The waivers to show for one entry: every required waiver, plus any it has a copy of. */
export function waiversOnFile(
  dogs: readonly EntryDog[],
  required: readonly ShowWaiver[],
  acceptances: readonly AcceptanceRow[]
): WaiverOnFile[] {
  const nameOf = new Map(dogs.map(dog => [dog.dogId, dog.dogName]));
  const mine = acceptances.filter(row => nameOf.has(row.dogId));
  const titles = new Map<string, string>();
  for (const waiver of required) titles.set(waiver.waiverId, waiver.title);
  for (const row of mine) if (!titles.has(row.waiverId)) titles.set(row.waiverId, row.title);
  const requiredIds = new Set(required.map(waiver => waiver.waiverId));

  return [...titles.entries()]
    .map(([waiverId, title]) => {
      const rows = mine.filter(row => row.waiverId === waiverId);
      // One line per dog and acceptance, as the server records them. Rows are not merged into
      // "one signing": the table has no signing-event id, and guessing one from times and names
      // either split one checkout or merged two (Codex, PR 5333 rounds 1 and 2).
      const groups: AcceptanceGroup[] = rows.map(row => ({
        first: row,
        dogNames: [nameOf.get(row.dogId) ?? 'a dog'],
      }));
      const covered = new Set(rows.map(row => row.dogId));
      return {
        waiverId,
        title,
        required: requiredIds.has(waiverId),
        groups,
        missingDogNames: requiredIds.has(waiverId)
          ? dogs.filter(dog => !covered.has(dog.dogId)).map(dog => dog.dogName)
          : [],
      };
    })
    .sort((a, b) => a.title.localeCompare(b.title));
}

function when(iso: string): string {
  return new Date(iso).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** "Version 3, online, signed "Jane Smith", Dec 12, 2026, 7:41 PM. Covers Biscuit and Juniper." */
export function acceptanceLine(group: AcceptanceGroup): string {
  const row = group.first;
  const covers = `Covers ${namesForWaiver(group.dogNames)}.`;
  if (row.method === 'paper') {
    const by = row.recordedByName ? ` by ${row.recordedByName}` : '';
    const signer = row.signedName ?? row.signerName;
    return `Version ${row.version}, paper copy recorded${by}, ${when(row.acceptedAt)}.${signer ? ` Signer: ${signer}.` : ''} ${covers}`;
  }
  const signed = row.signedName ? `signed "${row.signedName}"` : 'accepted';
  return `Version ${row.version}, online, ${signed}, ${when(row.acceptedAt)}. ${covers}`;
}

/** The line above the accepted text in the dialog. */
export function acceptedByLine(group: AcceptanceGroup): string {
  const row = group.first;
  const who = row.signedName ?? row.signerName ?? 'The owner';
  const how = row.method === 'paper' ? 'on a signed paper copy' : 'online';
  return `Accepted by ${who} ${how}, ${when(row.acceptedAt)}, for ${namesForWaiver(group.dogNames)}.`;
}

/** Said when the club has moved on since: the text below is still what was accepted. */
export function laterVersionLine(group: AcceptanceGroup): string | null {
  const row = group.first;
  if (row.currentVersion <= row.version) return null;
  return `The club has changed this waiver since. The current text is version ${row.currentVersion}. This is the text that was accepted.`;
}

/** Print the accepted copy in full, in its own window. */
export function printAcceptedWaiver(group: AcceptanceGroup, text: AcceptedText): void {
  const win = window.open('', '_blank', 'width=700,height=800');
  if (!win) return;
  const later = laterVersionLine(group);
  win.document.write(`<!DOCTYPE html>
<html>
<head>
  <title>${escapeHtml(text.title)}, version ${text.version}</title>
  <style>
    body{font-family:sans-serif;max-width:680px;margin:32px auto;padding:0 16px;line-height:1.5}
    .meta{color:#444;font-size:14px}
    .body{white-space:pre-wrap;margin-top:16px}
  </style>
</head>
<body>
  <h1>${escapeHtml(text.title)}, version ${text.version}</h1>
  <p class="meta">${escapeHtml(acceptedByLine(group))}</p>
  ${later ? `<p class="meta">${escapeHtml(later)}</p>` : ''}
  <div class="body">${escapeHtml(text.body)}</div>
</body>
</html>`);
  win.document.close();
  win.focus();
  win.print();
}
