/**
 * MYK9-3670: when the spots left cannot be read on Payment, a class that has filled is not offered
 * the waitlist or over the limit before Submit; the server refuses it and only the receipt says so.
 * A class already set to the waitlist cannot be confirmed either, which holds Submit.
 * The same two reads the step's checks use (shared cache), so Try again refreshes those too.
 */
import { Info } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useSavesEntryOnDevice } from '@/features/registration/entrySaveTarget';
import { useStaffCapacity } from '@/hooks/queries/useStaffCapacity';
import { useClassAvailability } from '@/hooks/useClassAvailability';

export function StaffSpotsCheckAlert({ showId }: { showId: string }) {
  // An entry kept on this device counts its own, and nobody can join a waitlist offline.
  const savesOnDevice = useSavesEntryOnDevice(true);
  const counts = useStaffCapacity(showId, !savesOnDevice);
  const classList = useClassAvailability(showId, { enabled: !savesOnDevice });
  if (savesOnDevice || (!counts.failed && !classList.error)) return null;

  return (
    <Alert>
      <Info className="h-4 w-4" />
      <AlertDescription>
        <span className="flex flex-wrap items-center gap-2">
          <span>
            We could not check the spots left. A class that has filled may be left out when you
            submit, and a waitlist choice may be held until the check works.
          </span>
          <Button
            type="button"
            variant="outline"
            size="touch"
            onClick={() => {
              counts.retry();
              void classList.refetch();
            }}
          >
            Try again
          </Button>
        </span>
      </AlertDescription>
    </Alert>
  );
}
