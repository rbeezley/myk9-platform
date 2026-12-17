import { useCallback, useState } from 'react';
import { useAuthContext } from '@/hooks/useAuthContext';
import { readPersistedAuthUserId } from '@/services/database/persistedAuthUserId';
import { mutationManager } from '@/services/replication/sharedMutationManager';
import {
  buildUnsentWorkCopy,
  parseUnsentWorkCopy,
  restoreUnsentWorkCopy,
} from '@/services/replication/unsentWorkCopy';
import { announceUnsentChanged } from '@/hooks/useUnsentWork';
import { saveCopyFile } from './saveCopyFile';

export interface CopyMessage {
  tone: 'ok' | 'problem';
  text: string;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Save and load a copy of this laptop's unsent work (MYK9-3136). */
export function useUnsentCopy() {
  const { user } = useAuthContext();
  const accountId = user?.id ?? readPersistedAuthUserId();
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

  const load = useCallback(
    async (file: File) => {
      if (!accountId) {
        setMessage({ tone: 'problem', text: 'Sign in before loading a saved copy.' });
        return;
      }
      setBusy(true);
      setMessage(null);
      try {
        const parsed = parseUnsentWorkCopy(await file.text());
        if (!parsed.ok) {
          setMessage({ tone: 'problem', text: parsed.reason });
          return;
        }
        const result = await restoreUnsentWorkCopy(parsed.copy, accountId);
        if (!result.ok) {
          setMessage({ tone: 'problem', text: result.reason });
          return;
        }
        announceUnsentChanged();
        window.dispatchEvent(new CustomEvent('replication:mutation-queued', { detail: {} }));
        mutationManager.requestUpload();
        const already =
          result.alreadyHere > 0 ? ` ${result.alreadyHere} were already on this laptop.` : '';
        setMessage({
          tone: 'ok',
          text: `Loaded ${plural(result.restored, 'change', 'changes')}. They will be sent when this laptop is connected.${already}`,
        });
      } catch {
        setMessage({ tone: 'problem', text: "Couldn't load that file. Nothing was changed." });
      } finally {
        setBusy(false);
      }
    },
    [accountId]
  );

  return { save, load, busy, message };
}
