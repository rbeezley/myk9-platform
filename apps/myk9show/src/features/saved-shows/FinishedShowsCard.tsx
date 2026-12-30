import { useCallback, useEffect, useState, type MouseEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { logger } from '@/services/LoggingService';
import { withCacheClearLock } from '@/services/cacheClearGate';
import { UNSENT_WORK_REFRESH_EVENTS } from '@/hooks/useUnsentWork';
import { formatDateRange } from '@/utils/date-format';
import {
  listFinishedShowsOnDevice,
  removeShowFromDevice,
  type FinishedShow,
} from './finishedShowStorage';

const REFRESH_MS = 15_000;

export function FinishedShowsCard() {
  const queryClient = useQueryClient();
  const [shows, setShows] = useState<FinishedShow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<FinishedShow | null>(null);
  const [isRemoving, setIsRemoving] = useState(false);

  // Read straight from the device, not through a query: a query pauses while offline.
  const load = useCallback(async () => {
    try {
      setShows(await listFinishedShowsOnDevice());
    } catch (cause) {
      logger.warn('[saved-shows] Could not read the shows on this device', 'replication', {
        cause,
      });
      setError('We could not read the shows saved on this device.');
    }
  }, []);

  // Changes send while this page is open, so it looks again when the unsent count would.
  useEffect(() => {
    const refresh = () => void load();
    refresh();
    for (const name of UNSENT_WORK_REFRESH_EVENTS) window.addEventListener(name, refresh);
    const interval = setInterval(refresh, REFRESH_MS);
    return () => {
      for (const name of UNSENT_WORK_REFRESH_EVENTS) window.removeEventListener(name, refresh);
      clearInterval(interval);
    };
  }, [load]);

  const remove = async (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    if (!selected) return;
    setIsRemoving(true);
    setError(null);
    try {
      const result = await withCacheClearLock(() => removeShowFromDevice(selected.id));
      if (result === null) setError('Another clear is already in progress. Try again in a moment.');
      if (result === 'not-removable') {
        setError(`${selected.name} has changed, so it stays on this device.`);
      }
      void queryClient.invalidateQueries();
    } catch (cause) {
      logger.warn('[saved-shows] Could not remove a show from this device', 'replication', {
        cause,
      });
      setError(`We could not remove ${selected.name}. Try again.`);
    } finally {
      await load();
      setIsRemoving(false);
      setSelected(null);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Finished shows on this device</CardTitle>
        <CardDescription>
          Remove a closed show to make room. It downloads again if you open it with internet.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        )}
        {shows?.length === 0 && (
          <p className="text-sm text-muted-foreground">
            No finished shows to remove yet. A closed show appears here a couple of days after it
            ends.
          </p>
        )}
        {shows && shows.length > 0 && (
          <ul className="divide-y">
            {shows.map(show => (
              <li
                key={show.id}
                className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-0.5">
                  <p className="font-medium">{show.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {formatDateRange(show.startDate, show.endDate)}
                  </p>
                  {show.hasUnsentChanges && (
                    <p className="text-sm font-medium text-warning">
                      Has changes that are not sent yet. Connect to the internet first.
                    </p>
                  )}
                </div>
                <Button
                  variant="outline"
                  size="lg"
                  className="shrink-0"
                  disabled={show.hasUnsentChanges || isRemoving}
                  aria-label={`Remove ${show.name} from this device`}
                  onClick={() => setSelected(show)}
                >
                  Remove from this device
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <AlertDialog open={selected !== null} onOpenChange={open => !open && setSelected(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this show from this device?</AlertDialogTitle>
            <AlertDialogDescription>
              {selected?.name} will not be viewable offline. It downloads again when you open it
              with internet. Nothing is deleted from myK9Show.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction onClick={remove} disabled={isRemoving}>
              Remove from this device
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
