import { ChevronDown } from 'lucide-react';
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from '@/components/ui/collapsible';
import { Skeleton } from '@/components/ui/skeleton';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import DelightfulError from '@/components/ui/DelightfulError';
import { namesForWaiver } from '@/features/waivers/clubWaivers';
import type { WizardClubWaivers } from '@/features/waivers/useWizardClubWaivers';

export interface ClubWaiversSectionProps {
  clubWaivers: WizardClubWaivers;
  /** Call names of the dogs in this entry, in the order the exhibitor picked them. */
  dogNames: readonly string[];
  hostingClubName?: string | undefined;
}

/**
 * MYK9-3064: one box per club waiver, naming every dog in the entry. Never pre-ticked: the
 * exhibitor reads the version shown and ticks it herself, and that exact version is what is
 * recorded when she submits or pays.
 */
export const ClubWaiversSection = ({
  clubWaivers,
  dogNames,
  hostingClubName,
}: ClubWaiversSectionProps) => {
  const { status, waivers, isAccepted, setAccepted, retry } = clubWaivers;
  if (status === 'none') return null;

  if (status === 'loading') {
    return (
      <div className="space-y-3" data-testid="club-waivers-skeleton">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-5 w-3/4" />
      </div>
    );
  }

  if (status === 'unavailable') {
    return (
      <DelightfulError
        variant="inline"
        message="We could not load the club waivers for this show. You need to accept them before entering, so this step cannot continue until they load."
        reset={retry}
      />
    );
  }

  const dogs = namesForWaiver(dogNames);
  const club = hostingClubName?.trim() || 'The hosting club';

  return (
    <section className="space-y-4" aria-labelledby="club-waivers-heading">
      <div>
        <h4 id="club-waivers-heading" className="text-base font-semibold">
          Club waivers
        </h4>
        <p className="text-base text-muted-foreground">
          {club} asks you to accept {waivers.length === 1 ? 'this waiver' : 'these waivers'} for{' '}
          {dogs}. Open each one to read it.
        </p>
      </div>
      {waivers.map(waiver => {
        const checkboxId = `club-waiver-${waiver.versionId}`;
        return (
          <div key={waiver.versionId} className="space-y-3">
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
            <div className="flex min-h-11 items-start gap-3">
              <Checkbox
                id={checkboxId}
                checked={isAccepted(waiver.versionId)}
                onCheckedChange={checked => setAccepted(waiver.versionId, checked === true)}
                className="mt-1"
              />
              <Label htmlFor={checkboxId} className="text-base leading-snug font-normal">
                I have read {waiver.title} and accept it for {dogs}.
              </Label>
            </div>
          </div>
        );
      })}
    </section>
  );
};
