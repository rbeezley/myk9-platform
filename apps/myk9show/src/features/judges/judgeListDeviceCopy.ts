/**
 * A device copy of the judge list the class judge picker offers (MYK9-3139).
 *
 * `people` is not replicated, so the list of judges comes from PostgREST. With no signal the
 * picker could only say "We couldn't load the judge list", although the pick itself is saved on
 * the device and sent later. Each online read of the list leaves a copy behind here, and the
 * picker uses it only while the live list is unavailable.
 *
 * Only what the picker needs: id, first and last name, and the registries each judge holds an
 * ACTIVE qualification for. No email, phone or address is written to device storage. Scoped to
 * the signed-in account, like the owner-name copy, and cleared on sign-out. The server's list
 * always wins and replaces the copy.
 */
import { readPersistedAuthUserId } from '@/services/database/persistedAuthUserId';

const KEY_PREFIX = 'myk9.judgeList.v1:';

interface JudgeToKeep {
  id: string;
  firstName?: string | null | undefined;
  lastName?: string | null | undefined;
  judgeQualifications?:
    | readonly { status?: string | null | undefined; organization?: string | null | undefined }[]
    | null
    | undefined;
}

/** What the picker reads back: the same fields `selectQualifiedJudges` and the name lookup use. */
export interface CopiedJudge {
  id: string;
  firstName: string;
  lastName: string;
  judgeQualifications: { status: 'Active'; organization: string }[];
}

/** The signed-in account's key. Capture it before an await so a late response cannot land under the next account. */
export function judgeListCopyKey(): string | null {
  const userId = readPersistedAuthUserId();
  return userId ? `${KEY_PREFIX}${userId}` : null;
}

/** Keep these judges for the account `key` names, only while `key` is still the signed-in account. Best effort. */
export function rememberJudgeList(judges: readonly JudgeToKeep[], key: string | null): void {
  if (typeof window === 'undefined' || !key || judgeListCopyKey() !== key) return;
  try {
    const kept = judges.map(judge => ({
      i: judge.id,
      f: judge.firstName ?? '',
      l: judge.lastName ?? '',
      o: (judge.judgeQualifications ?? [])
        .filter(q => q.status === 'Active' && q.organization)
        .map(q => q.organization as string),
    }));
    window.localStorage.setItem(key, JSON.stringify(kept));
  } catch {
    // Storage full or blocked: with no signal the picker keeps its "couldn't load" message.
  }
}

/** The saved judges, or undefined when none were ever saved for this account. */
export function recallJudgeList(key: string | null): CopiedJudge[] | undefined {
  if (typeof window === 'undefined' || !key) return undefined;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return undefined;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return undefined;
    const judges: CopiedJudge[] = [];
    for (const item of parsed as Record<string, unknown>[]) {
      if (typeof item?.i !== 'string' || !Array.isArray(item.o)) continue;
      judges.push({
        id: item.i,
        firstName: typeof item.f === 'string' ? item.f : '',
        lastName: typeof item.l === 'string' ? item.l : '',
        judgeQualifications: (item.o as unknown[])
          .filter((org): org is string => typeof org === 'string')
          .map(organization => ({ status: 'Active' as const, organization })),
      });
    }
    return judges;
  } catch {
    return undefined;
  }
}

/** Drop every account's copy (sign-out). */
export function clearJudgeListCopy(): void {
  if (typeof window === 'undefined') return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key?.startsWith(KEY_PREFIX)) keys.push(key);
    }
    for (const key of keys) window.localStorage.removeItem(key);
  } catch {
    // Nothing to clear when storage is unavailable.
  }
}
