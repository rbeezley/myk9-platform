/**
 * MYK9-3832: who accepted the registry's entry agreement for one exhibitor's entry, in the Entry
 * Management card beside the club waivers. Shown only to the show's secretary (the server refuses
 * anyone else, and then nothing is shown).
 */
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { namesForWaiver } from '@/features/waivers/clubWaivers';
import type { EntryDog } from '@/features/waivers/acceptancesOnFile';
import {
  agreementLine,
  dogsWithoutRecord,
  fetchShowEntryAgreements,
  refusedHere,
  showEntryAgreementsKey,
  type EntryAgreementRow,
} from '@/features/entryAgreement/agreementsOnFile';

export function EnrollmentAgreementOnFile({
  showId,
  dogs,
}: {
  showId: string | undefined;
  dogs: readonly EntryDog[];
}) {
  const [viewing, setViewing] = useState<EntryAgreementRow | null>(null);
  const dogIds = useMemo(() => dogs.map(dog => dog.dogId), [dogs]);
  const records = useQuery({
    queryKey: showEntryAgreementsKey(showId ?? '', dogIds),
    queryFn: () => fetchShowEntryAgreements(showId!, dogIds),
    enabled: !!showId && dogIds.length > 0,
    staleTime: 30_000,
    retry: (count, error) => !refusedHere(error) && count < 2,
  });

  if (!showId || refusedHere(records.error)) return null;
  if (records.isError) {
    return (
      <div className="mt-3 border-t pt-3 text-sm">
        <h4 className="font-semibold">Entry agreement</h4>
        <p className="flex flex-wrap items-center gap-2 text-muted-foreground">
          Couldn't load who accepted the entry agreement.
          <Button
            type="button"
            variant="link"
            className="h-auto min-h-11 p-0"
            onClick={() => void records.refetch()}
          >
            Try again
          </Button>
        </p>
      </div>
    );
  }
  if (!records.data) return null;
  const missing = dogsWithoutRecord(dogs, records.data);
  const nameOf = new Map(dogs.map(dog => [dog.dogId, dog.dogName]));

  return (
    <section className="mt-3 border-t pt-3" aria-label="Entry agreement on file">
      <h4 className="font-semibold">Entry agreement</h4>
      <ul className="mt-1 space-y-1 text-sm text-muted-foreground">
        {records.data.map(row => (
          <li key={row.acceptanceId} className="flex flex-wrap items-center gap-x-2">
            <span>
              <span className="font-medium text-foreground">
                {nameOf.get(row.dogId) ?? 'A dog'}
              </span>
              : {agreementLine(row)}
            </span>
            <Button
              type="button"
              variant="link"
              className="h-auto min-h-11 p-0"
              aria-label={`View the entry agreement accepted for ${nameOf.get(row.dogId) ?? 'a dog'}`}
              onClick={() => setViewing(row)}
            >
              View wording
            </Button>
          </li>
        ))}
      </ul>
      {missing.length > 0 && (
        <p className="text-sm text-warning">No record for {namesForWaiver(missing)}.</p>
      )}
      <Dialog open={!!viewing} onOpenChange={open => !open && setViewing(null)}>
        <DialogContent className="flex max-h-[85vh] flex-col">
          <DialogHeader>
            <DialogTitle>{viewing?.organization} entry agreement</DialogTitle>
            <DialogDescription>{viewing ? agreementLine(viewing) : ''}</DialogDescription>
          </DialogHeader>
          <div
            tabIndex={0}
            className="min-h-0 overflow-y-auto whitespace-pre-wrap rounded-md border bg-muted/30 p-3 text-sm"
          >
            {viewing?.agreementText}
          </div>
          <DialogFooter>
            <Button type="button" className="min-h-11" onClick={() => setViewing(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
