import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useUnsentCopy, useOwnUnsentCount } from '@/features/unsent-copy/useUnsentCopy';
import { usePWAInstall } from '@/hooks/usePWAInstall';
import { useUnsentWork } from '@/hooks/useUnsentWork';
import { requestPersistentStorage } from '@/lib/persistentStorage';

/** True once the browser has refused to keep this device's saved data (MYK9-3168). */
function useStorageRefused(): boolean {
  const [refused, setRefused] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void requestPersistentStorage().then(status => {
      if (!cancelled) setRefused(status === 'not-persisted');
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return refused;
}

const dismissKey = (showId: string) => `storage-not-kept-dismissed:${showId}`;

function readDismissed(showId: string): boolean {
  try {
    return sessionStorage.getItem(dismissKey(showId)) === '1';
  } catch {
    return false;
  }
}

function localToday(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

/**
 * Tells a secretary, before the show ends, that this browser may clear the saved show data on
 * this laptop. Offline work is kept there, so a cleared copy would lose changes not yet sent.
 */
export function StorageNotKeptNotice({
  endDate,
  showId,
}: {
  endDate: string | undefined;
  showId: string;
}) {
  const refused = useStorageRefused();
  const { isInstalled } = usePWAInstall();
  const unsent = useUnsentWork();
  const { accountId } = useUnsentCopy();
  const waiting = useOwnUnsentCount(accountId, unsent) > 0;
  const [dismissed, setDismissed] = useState(() => readDismissed(showId));
  if (!refused || dismissed) return null;
  if (endDate && endDate.slice(0, 10) < localToday()) return null;
  return (
    <div
      role="status"
      className="mt-4 rounded-md border border-warning/30 bg-warning/10 px-4 py-3 text-sm"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-3">
        <div className="min-w-0 flex-1 basis-40 font-medium text-foreground">
          {isInstalled
            ? 'This browser may clear the show data saved on this laptop.'
            : 'To keep this show safe offline, install the app before show day.'}
        </div>
        <button
          type="button"
          className="min-h-11 shrink-0 rounded-md px-3 text-sm font-medium underline"
          onClick={() => {
            try {
              sessionStorage.setItem(dismissKey(showId), '1');
            } catch {
              // Dismissing still works for this visit when storage is unavailable.
            }
            setDismissed(true);
          }}
        >
          Dismiss
        </button>
      </div>
      <p className="mt-1 text-muted-foreground">
        If the internet drops on show day, changes made offline are kept only on this laptop.{' '}
        {!isInstalled && (
          <>
            <Link className="underline" to="/account?section=install">
              Installing the app
            </Link>{' '}
            makes it less likely the browser clears them.{' '}
          </>
        )}
        {waiting ? (
          <>
            Changes are waiting to be sent, so{' '}
            <Link className="underline" to="/account?section=data">
              save a copy of unsent work
            </Link>
            .
          </>
        ) : (
          <>
            If you work offline on show day, a Save a copy of unsent work button will appear in the
            show header.
          </>
        )}
      </p>
    </div>
  );
}
