import { useCallback, useEffect, useState } from 'react';
import { useAuthContext } from '@/hooks/useAuthContext';
import {
  readPersistedAuthIsAnonymous,
  readPersistedAuthUserId,
} from '@/services/database/persistedAuthUserId';
import { buildUnsentWorkCopy, readUnsentChanges } from '@/services/replication/unsentWorkCopy';
import { replicatedEntriesTable } from '@/services/replication/ReplicatedEntriesTable';
import { loadSummaryText, loadUnsentCopy, parseUnsentCopy } from './loadUnsentCopy';
import { saveCopyFile } from './saveCopyFile';

export interface CopyMessage {
  tone: 'ok' | 'problem';
  text: string;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Save a copy of this laptop's unsent work (MYK9-3136). */
export function useUnsentCopy() {
  const { user } = useAuthContext();
  const accountId = user?.id ?? readPersistedAuthUserId();
  // A passcode (ringside) session's work is not this account's to save or load.
  const canUse =
    Boolean(accountId) &&
    user?.is_anonymous !== true &&
    !(accountId && readPersistedAuthIsAnonymous(accountId));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<CopyMessage | null>(null);

  const save = useCallback(async () => {
    if (!accountId) {
      setMessage({ tone: 'problem', text: 'Sign in to save a copy of your unsent work.' });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const copy = await buildUnsentWorkCopy(accountId);
      if (copy.changes.length === 0) {
        setMessage({
          tone: 'ok',
          text: 'Nothing is waiting to be sent, so there is nothing to save.',
        });
        return;
      }
      if ((await saveCopyFile(copy)) === 'saved') {
        setMessage({
          tone: 'ok',
          text: `Saved a copy of ${plural(copy.changes.length, 'change', 'changes')}. Keep the file somewhere other than this laptop.`,
        });
      }
    } catch {
      setMessage({ tone: 'problem', text: "Couldn't save the copy. Try again." });
    } finally {
      setBusy(false);
    }
  }, [accountId]);

  /** Load a saved copy: scores and check-ins go back through the normal write path (MYK9-3169). */
  const load = useCallback(
    async (file: File) => {
      if (!accountId) {
        setMessage({ tone: 'problem', text: 'Sign in to load a saved copy.' });
        return;
      }
      setBusy(true);
      setMessage(null);
      try {
        const parsed = parseUnsentCopy(await file.text(), accountId);
        if (!parsed.ok) {
          setMessage({ tone: 'problem', text: parsed.reason });
          return;
        }
        const summary = await loadUnsentCopy(parsed.copy, replicatedEntriesTable);
        setMessage({ tone: summary.failed > 0 ? 'problem' : 'ok', text: loadSummaryText(summary) });
      } catch {
        setMessage({ tone: 'problem', text: "Couldn't load that file. Try again." });
      } finally {
        setBusy(false);
      }
    },
    [accountId]
  );

  return { save, load, busy, message, canUse, accountId };
}

/** How many unsent changes belong to this account (the copy holds only these). */
export function useOwnUnsentCount(accountId: string | null | undefined, readNow: unknown): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let cancelled = false;
    if (!accountId) return;
    readUnsentChanges(accountId)
      .then(changes => {
        if (!cancelled) setCount(changes.length);
      })
      .catch(() => {
        if (!cancelled) setCount(0);
      });
    return () => {
      cancelled = true;
    };
  }, [accountId, readNow]);
  return accountId ? count : 0;
}
