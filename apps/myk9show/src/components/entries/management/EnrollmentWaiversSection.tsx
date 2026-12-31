/**
 * MYK9-3064 (part 3b-2): the club waivers on file for one exhibitor's entry, in the Entry
 * Management card the secretary already opens. Shown only to the show's secretary (the server
 * refuses anyone else, and then nothing is shown) and only at a show with club waivers on file
 * or required. "View accepted text" opens the exact version that was accepted, even after the
 * club changed it.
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
import {
  acceptanceLine,
  acceptedByLine,
  fetchAcceptedText,
  fetchShowWaiverAcceptances,
  laterVersionLine,
  printAcceptedWaiver,
  showWaiverAcceptancesKey,
  waiversOnFile,
  type AcceptanceGroup,
  type EntryDog,
} from '@/features/waivers/acceptancesOnFile';
import { showWaiversQueryOptions } from '@/features/waivers/showWaiversQuery';
import { EnrollmentAgreementOnFile } from './EnrollmentAgreementOnFile';
import { refusedHere } from '@/features/entryAgreement/agreementsOnFile';

export const ACCEPTED_TEXT_OFFLINE =
  'Opening the accepted text needs a connection. It will show here once you are back online.';

interface Props {
  showId: string | undefined;
  dogs: readonly EntryDog[];
}

/** What was signed for this entry: the registry's entry agreement, then the club waivers. */
export function EnrollmentWaiversSection(props: Props) {
  return (
    <>
      <EnrollmentAgreementOnFile {...props} />
      <ClubWaiversOnFile {...props} />
    </>
  );
}

function ClubWaiversOnFile({ showId, dogs }: Props) {
  const [viewing, setViewing] = useState<AcceptanceGroup | null>(null);
  const dogIds = useMemo(() => dogs.map(dog => dog.dogId), [dogs]);
  const acceptances = useQuery({
    queryKey: showWaiverAcceptancesKey(showId ?? '', dogIds),
    queryFn: () => fetchShowWaiverAcceptances(showId!, dogIds),
    enabled: !!showId,
    staleTime: 30_000,
    // A refusal means "not the secretary": asking again changes nothing.
    retry: (count, error) => !refusedHere(error) && count < 2,
  });
  const required = useQuery({
    // The shared read, so a list first fetched here is saved for an offline desk too (MYK9-3109).
    ...showWaiversQueryOptions(showId ?? ''),
    enabled: !!showId && acceptances.isSuccess,
  });

  if (!showId || refusedHere(acceptances.error)) return null;
  if (acceptances.isError || required.isError) {
    return (
      <div className="mt-3 border-t pt-3 text-sm">
        <h4 className="font-semibold">Waivers</h4>
        <p className="flex flex-wrap items-center gap-2 text-muted-foreground">
          Couldn't load the club waivers on file.
          <Button
            type="button"
            variant="link"
            className="h-auto min-h-11 p-0"
            onClick={() => {
              void acceptances.refetch();
              void required.refetch();
            }}
          >
            Try again
          </Button>
        </p>
      </div>
    );
  }
  if (!acceptances.data || !required.data) return null;
  const waivers = waiversOnFile(dogs, required.data, acceptances.data);
  if (waivers.length === 0) return null;

  return (
    <section className="mt-3 border-t pt-3" aria-label="Club waivers on file">
      <h4 className="font-semibold">Waivers</h4>
      <ul className="mt-1 space-y-2 text-sm">
        {waivers.map(waiver => (
          <li key={waiver.waiverId}>
            <p className="font-medium">
              {waiver.title}
              {!waiver.required && (
                <span className="font-normal text-muted-foreground"> (no longer required)</span>
              )}
            </p>
            {waiver.groups.map(group => (
              <div
                key={group.first.acceptanceId}
                className="flex flex-wrap items-center gap-x-2 text-muted-foreground"
              >
                <span>
                  <span className="font-medium text-foreground">
                    {group.first.method === 'paper' ? 'Paper on file' : 'Accepted'}
                  </span>
                  . {acceptanceLine(group)}
                </span>
                <Button
                  type="button"
                  variant="link"
                  className="h-auto min-h-11 p-0"
                  aria-label={`View the ${waiver.title} text accepted for ${namesForWaiver(group.dogNames)}`}
                  onClick={() => setViewing(group)}
                >
                  View accepted text
                </Button>
              </div>
            ))}
            {waiver.missingDogNames.length > 0 && (
              <p className="text-warning">
                Not on file for {namesForWaiver(waiver.missingDogNames)}.
              </p>
            )}
          </li>
        ))}
      </ul>
      <AcceptedTextDialog group={viewing} onClose={() => setViewing(null)} />
    </section>
  );
}

function AcceptedTextDialog({
  group,
  onClose,
}: {
  group: AcceptanceGroup | null;
  onClose: () => void;
}) {
  const acceptanceId = group?.first.acceptanceId;
  const text = useQuery({
    queryKey: ['waiver-acceptance-text', acceptanceId],
    queryFn: () => fetchAcceptedText(acceptanceId!),
    enabled: !!acceptanceId,
    // The text behind an acceptance never changes.
    staleTime: Infinity,
  });
  const later = group ? laterVersionLine(group) : null;
  return (
    <Dialog open={!!group} onOpenChange={open => !open && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {group ? `${group.first.title}, version ${group.first.version}` : ''}
          </DialogTitle>
          <DialogDescription>{group ? acceptedByLine(group) : ''}</DialogDescription>
        </DialogHeader>
        {later && <p className="text-sm">{later}</p>}
        {text.isError ? (
          <p className="text-sm text-destructive" role="alert">
            Couldn't load the accepted text. Check your connection and try again.
          </p>
        ) : text.data ? (
          <div className="whitespace-pre-wrap rounded-md border bg-muted/30 p-3 text-sm">
            {text.data.body}
          </div>
        ) : text.fetchStatus === 'paused' ? (
          // Offline, the read waits for the signal instead of failing: say so, not "Loading".
          <p className="text-sm text-muted-foreground" role="status">
            {ACCEPTED_TEXT_OFFLINE}
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">Loading the accepted text.</p>
        )}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={!text.data}
            onClick={() => group && text.data && printAcceptedWaiver(group, text.data)}
          >
            Print
          </Button>
          <Button type="button" className="min-h-11" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
