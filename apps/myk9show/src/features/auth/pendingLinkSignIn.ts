/**
 * MYK9-3836, MYK9-3840: an emailed password link signs the person in before any password
 * exists. Until one is saved, that sign-in is recorded here, outside any screen, so it can be
 * ended when its time runs out wherever in the app (and in whichever tab) they are by then.
 *
 * One record: a new link's sign-in replaces the one in storage, so only the latest can apply.
 */
import { tokenSessionId } from '@/features/step-up/stepUpToken';
import { isLinkStillOpen } from './verifiedPassword';

export interface PendingLinkSignIn {
  /** The sign-in the link created (the token's `session_id`). */
  sessionId: string;
  verifiedAt: number;
  /** The password screen the link opened; signing out returns there to say what happened. */
  screen: '/reset-password' | '/set-password';
  /** A save is under way until this time and must report its own result first. */
  savingUntil?: number | undefined;
}

export const PENDING_LINK_KEY = 'myk9-pending-link-sign-in';

// Where storage is blocked, auth-js keeps the sign-in in memory, so the record must too.
let unstored: PendingLinkSignIn | null = null;

export function readPendingLink(): PendingLinkSignIn | null {
  try {
    const raw = window.localStorage.getItem(PENDING_LINK_KEY);
    if (!raw) return unstored;
    const record = JSON.parse(raw) as Partial<PendingLinkSignIn>;
    const valid = typeof record.sessionId === 'string' && typeof record.verifiedAt === 'number';
    return valid ? (record as PendingLinkSignIn) : null;
  } catch {
    return unstored;
  }
}

function write(record: PendingLinkSignIn | null) {
  try {
    if (record) window.localStorage.setItem(PENDING_LINK_KEY, JSON.stringify(record));
    else window.localStorage.removeItem(PENDING_LINK_KEY);
    unstored = null;
  } catch {
    unstored = record;
  }
}

export const startPendingLink = (record: PendingLinkSignIn) => write(record);

// MYK9-3848: whether the link this page load opened has been refused. Links arrive as full
// page loads, so a load on the callback counts as verifying until told otherwise.
let linkFailed = false;
export const markLinkVerifying = () => {
  linkFailed = false;
};
export const markLinkFailed = () => {
  linkFailed = true;
};
export const isVerifyingLink = () => !linkFailed;

/** Change the record only while it still speaks for `sessionId`. */
function update(sessionId: string | undefined, changes: Partial<PendingLinkSignIn>) {
  const record = readPendingLink();
  if (record && record.sessionId === sessionId) write({ ...record, ...changes });
}

export const holdPendingLink = (sessionId: string | undefined, ms: number) =>
  update(sessionId, { savingUntil: Date.now() + ms });

export const releasePendingLink = (sessionId: string | undefined) =>
  update(sessionId, { savingUntil: undefined });

/** The server called the link too old: it has run out, whatever this device's clock says. */
export const expirePendingLink = (sessionId: string | undefined) =>
  update(sessionId, { verifiedAt: 0 });

/** Whether `token` belongs to the recorded link sign-in and that link has run out. */
export function isRunOutLinkToken(token: unknown): boolean {
  const record = readPendingLink();
  if (!record || isLinkStillOpen(record) || typeof token !== 'string') return false;
  return tokenSessionId(token) === record.sessionId;
}

/** A password now exists (or the sign-in is gone): nothing left to end. */
export function clearPendingLink(sessionId?: string) {
  if (sessionId === undefined || readPendingLink()?.sessionId === sessionId) write(null);
}
