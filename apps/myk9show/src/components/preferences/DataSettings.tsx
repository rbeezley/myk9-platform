/**
 * Data Settings Component
 *
 * Saved-data management (finished shows, drafts and settings) for staff (hidden from exhibitor-only accounts by AccountPage).
 * myK9Show saves show data on the device automatically; there are no knobs to configure.
 */

import { useState, type MouseEvent } from 'react';
import { HardDrive } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { databaseManager, REPLICATION_STORES } from '@myk9/replication';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
import { useOfflineScoringStore } from '@/store/offlineScoringStore';
import { withCacheClearLock } from '@/services/cacheClearGate';
import { decideClearCache } from './clearCacheGuard';
import { UnsentCopyPanel } from '@/features/unsent-copy/UnsentCopyPanel';
import { FinishedShowsCard } from '@/features/saved-shows/FinishedShowsCard';

const CACHE_KEYS_TO_CLEAR = [
  'myk9-cart-storage',
  'draft-storage',
  'armband-storage',
  'myk9-notification-preferences',
  'myk9show-offline-scoring-storage',
];
const DISPOSABLE_DATABASES = ['myK9ShowDB'];

export function DataSettings() {
  const queryClient = useQueryClient();
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [isChecking, setIsChecking] = useState(false);

  const inspectPendingWork = async () => {
    const replicationDb = await databaseManager.getDatabase(REPLICATION_STORES.PENDING_MUTATIONS);
    const pendingMutationCount = await replicationDb.count(REPLICATION_STORES.PENDING_MUTATIONS);
    const offlineSyncQueueCount = useOfflineScoringStore.getState().syncQueue.length;
    return decideClearCache({ pendingMutationCount, offlineSyncQueueCount });
  };

  const handleClearCache = async () => {
    setIsChecking(true);
    setCheckError(null);
    try {
      const decision = await inspectPendingWork();

      if (!decision.allowed) {
        setPendingCount(decision.pendingCount);
        return;
      }

      setPendingCount(0);
      setIsConfirmOpen(true);
    } catch {
      setPendingCount(0);
      setCheckError(
        'We could not check for changes that have not been sent. Connect to the internet and try again.'
      );
    } finally {
      setIsChecking(false);
    }
  };

  const clearCache = () => {
    for (const key of CACHE_KEYS_TO_CLEAR) {
      localStorage.removeItem(key);
    }

    queryClient.clear();

    for (const databaseName of DISPOSABLE_DATABASES) {
      try {
        window.indexedDB?.deleteDatabase(databaseName);
      } catch {
        // IndexedDB cleanup is best-effort.
      }
    }

    window.location.reload();
  };

  const handleConfirmClearCache = async (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    setIsChecking(true);
    setCheckError(null);
    try {
      const result = await withCacheClearLock(async () => {
        const decision = await inspectPendingWork();
        if (!decision.allowed) {
          setIsConfirmOpen(false);
          setPendingCount(decision.pendingCount);
          return false;
        }

        clearCache();
        return true;
      });
      if (result === null) {
        setCheckError('Another clear is already in progress. Try again in a moment.');
      }
    } catch {
      setIsConfirmOpen(false);
      setPendingCount(0);
      setCheckError(
        'We could not check for changes that have not been sent. Connect to the internet and try again.'
      );
    } finally {
      setIsChecking(false);
    }
  };

  return (
    <div className="space-y-6">
      <FinishedShowsCard />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <HardDrive className="h-5 w-5" />
            Drafts and settings
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted-foreground">
              Removes unfinished entries, drafts, armband data and notification settings from this
              device, then restarts the app. Saved shows stay.
            </p>
            <Button
              variant="outline"
              size="lg"
              className="shrink-0"
              onClick={handleClearCache}
              disabled={isChecking}
            >
              {isChecking ? 'Checking…' : 'Clear drafts and settings'}
            </Button>
          </div>
          {pendingCount > 0 && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {pendingCount === 1
                ? 'You have 1 change that has not been sent yet.'
                : `You have ${pendingCount} changes that have not been sent yet.`}{' '}
              Connect to the internet and wait before clearing drafts and settings.
            </p>
          )}
          {checkError && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {checkError}
            </p>
          )}
          <UnsentCopyPanel />
          <p className="text-xs text-muted-foreground">
            myK9Show works offline automatically. Show data is saved on your device and sent when
            you are back online.
          </p>
        </CardContent>
      </Card>

      <AlertDialog open={isConfirmOpen} onOpenChange={setIsConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear drafts and settings?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes your unfinished entries, drafts, armband data and notification settings
              from this device. Saved shows, your account settings, login, and changes not yet sent
              are not removed.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep them</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmClearCache} disabled={isChecking}>
              {isChecking ? 'Checking…' : 'Clear drafts and settings'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
