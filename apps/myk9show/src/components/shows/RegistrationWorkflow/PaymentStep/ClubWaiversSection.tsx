import { ChevronDown } from 'lucide-react';
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from '@/components/ui/collapsible';
import { Skeleton } from '@/components/ui/skeleton';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import DelightfulError from '@/components/ui/DelightfulError';
import { joinTitles, namesForWaiver } from '@/features/waivers/clubWaivers';
import type { WizardClubWaivers } from '@/features/waivers/useWizardClubWaivers';

const WaiversSkeleton = () => (
  <div className="space-y-3" data-testid="club-waivers-skeleton">
    <Skeleton className="h-10 w-full" />
    <Skeleton className="h-5 w-3/4" />
  </div>
);

export interface ClubWaiversSectionProps {
  clubWaivers: WizardClubWaivers;
  /** Call names of the dogs in this entry, in the order the exhibitor picked them. */
  dogNames: readonly string[];
  hostingClubName?: string | undefined;
  /** Paper mode: the dogs' owner, who signed the paper copy. */
  ownerName?: string | undefined;
}

/**
 * MYK9-3064: the club waivers, then one typed-name signature that accepts all of them for every
 * dog in the entry (Richard, 2026-12-15). Never pre-filled: she types her own name, and only the
 * exact versions shown here are recorded when she submits or pays.
 *
 * Staff keying a mailed or desk entry (paper mode) tick each waiver they hold the owner's signed
 * paper copy of instead. Never ticked for them: a signed entry form does not prove the owner
 * signed a separate club waiver (approved mockup).
 */
export const ClubWaiversSection = ({
  clubWaivers,
  dogNames,
  hostingClubName,
  ownerName,
}: ClubWaiversSectionProps) => {
  const { mode, status, waivers, signedName, setSignedName, tickedVersionIds, setTicked, retry } =
    clubWaivers;
  const paper = mode === 'paper';
  if (status === 'none' || status === 'unread') return null;

  if (status === 'loading') return <WaiversSkeleton />;

  if (status === 'unavailable') {
    return (
      <DelightfulError
        variant="inline"
        message={
          paper
            ? 'We could not load the club waivers for this show. The owner must have signed them, so this step cannot continue until they load.'
            : 'We could not load the club waivers for this show. You need to accept them before entering, so this step cannot continue until they load.'
        }
        reset={retry}
      />
    );
  }

  const dogs = namesForWaiver(dogNames);
  const club = hostingClubName?.trim() || 'The hosting club';
  const owner = ownerName?.trim() || 'the owner';

  return (
    <section className="space-y-4" aria-labelledby="club-waivers-heading">
      <div>
        <h4 id="club-waivers-heading" className="text-base font-semibold">
          Club waivers
        </h4>
        <p className="text-base text-muted-foreground">
          {paper
            ? `${club} requires ${waivers.length === 1 ? 'this waiver' : 'these waivers'} for ${dogs}. Tick each one only when you hold ${owner}'s signed paper copy.`
            : `${club} asks you to accept ${waivers.length === 1 ? 'this waiver' : 'these waivers'} for ${dogs}. Open each one to read it.`}
        </p>
      </div>
      {waivers.map(waiver => (
        <div key={waiver.versionId} className="space-y-2">
          <Collapsible>
            <CollapsibleTrigger className="flex min-h-11 w-full items-center justify-between rounded-md border bg-muted/50 px-4 py-3 text-base font-medium hover:bg-muted transition-colors">
              <span>
                {waiver.title} (version {waiver.version})
              </span>
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            </CollapsibleTrigger>
            <CollapsibleContent>
              <div className="mt-2 max-h-[300px] overflow-y-auto rounded-md border bg-background p-4 text-base leading-relaxed whitespace-pre-line">
                {waiver.body}
              </div>
            </CollapsibleContent>
          </Collapsible>
          {paper && (
            // The whole padded row is the label: a 44px hit area on the desk tablet (docs/INTENT.md).
            <label
              htmlFor={`paper-waiver-${waiver.versionId}`}
              className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-border p-3"
            >
              <Checkbox
                id={`paper-waiver-${waiver.versionId}`}
                checked={tickedVersionIds.includes(waiver.versionId)}
                onCheckedChange={value => setTicked(waiver.versionId, value === true)}
                // Each box names its own waiver for a screen reader (Codex PR 5309 r3).
                aria-label={`I have ${owner}'s signed paper copy of ${waiver.title} (version ${waiver.version}).`}
                className="mt-0.5"
              />
              <span className="text-base">
                I have {owner}&apos;s signed paper copy of this waiver.
              </span>
            </label>
          )}
        </div>
      ))}
      {!paper && (
        <div className="space-y-2">
          <Label htmlFor="club-waiver-signature" className="text-base font-medium">
            Type your full name to sign
          </Label>
          <p id="club-waiver-signature-meaning" className="text-base text-muted-foreground">
            By typing your name, you accept {joinTitles(waivers)} for {dogs}.
          </p>
          <Input
            id="club-waiver-signature"
            value={signedName}
            onChange={event => setSignedName(event.target.value)}
            // Never filled in by the browser: the exhibitor types the signature themselves (Codex PR 5299 r1).
            autoComplete="off"
            maxLength={200}
            aria-describedby="club-waiver-signature-meaning"
            className="min-h-11 text-base"
          />
        </div>
      )}
    </section>
  );
};
