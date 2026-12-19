import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { usePWAInstall } from '@/hooks/usePWAInstall';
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
export function StorageNotKeptNotice({ endDate }: { endDate: string | undefined }) {
  const refused = useStorageRefused();
  const { isInstalled } = usePWAInstall();
  if (!refused) return null;
  if (endDate && endDate.slice(0, 10) < localToday()) return null;
  return (
    <div
      role="status"
      className="mt-4 rounded-md border border-warning/30 bg-warning/10 px-4 py-3 text-sm"
    >
      <div className="font-medium text-foreground">
        This browser may clear the show data saved on this laptop.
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
        Whenever changes are waiting,{' '}
        <Link className="underline" to="/account?section=data">
          save a copy of unsent work
        </Link>
        .
      </p>
    </div>
  );
}
