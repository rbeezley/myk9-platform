import { useEffect, useRef } from 'react';
import { ChevronDown } from 'lucide-react';
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from '@/components/ui/collapsible';
import { Skeleton } from '@/components/ui/skeleton';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import DelightfulError from '@/components/ui/DelightfulError';
import { useOrganizationAgreement } from '@/hooks/queries/useOrganizationAgreement';
import type { EntryAgreementSectionProps } from './types';

export const EntryAgreementSection = ({
  organization,
  agreed,
  onAgree,
  isOnBehalf = false,
  preTick = false,
}: EntryAgreementSectionProps) => {
  const { data, isLoading, isFetching, isError, isSuccess, isPlaceholderData, refetch } =
    useOrganizationAgreement(organization);
  // Matches the wizard's gate: "answered for THIS organization" is isSuccess
  // AND not placeholder data. Offline the query pauses (isLoading false,
  // isError false, no data) and the global placeholderData can carry another
  // show's agreement across a key change — both look like a resolved answer.
  const answered = isSuccess && !isPlaceholderData;
  // Placeholder data from the previous organization arrives with isLoading
  // false and isFetching true. That is an ordinary in-flight request, not a
  // failure — showing the retry error there tells the user something broke.
  const stillArriving = !answered && (isLoading || isFetching);

  // INTENT: a secretary keying a mail-in form already holds the exhibitor's
  // signed paper agreement, so the box arrives ticked (MYK9-1742). Once per
  // visit to this step, and only when there is an agreement to agree to: an
  // untick by the secretary stands. The tick is kept when she steps back from
  // Payment (MYK9-1799); after an emptied entry or a cleared dog selection the
  // wizard unticks it and this component, remounted, pre-ticks again.
  // Both the staff workflow AND an on-behalf role: the role alone is also true
  // for a secretary entering their own dog, who signed nothing.
  const shouldPreTick = preTick && isOnBehalf;
  const preTicked = useRef(false);
  const hasAgreement = answered && !!data;
  useEffect(() => {
    if (!shouldPreTick || !hasAgreement || preTicked.current) return;
    preTicked.current = true;
    if (!agreed) onAgree(true);
  }, [shouldPreTick, hasAgreement, agreed, onAgree]);

  if (stillArriving) {
    return (
      <div className="space-y-3" data-testid="agreement-skeleton">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-5 w-3/4" />
      </div>
    );
  }

  if (isError || !answered) {
    return (
      <DelightfulError
        variant="inline"
        message={`We could not load the ${organization} entry agreement. You need to agree to it before entering, so this step cannot continue until it loads.`}
        reset={refetch}
      />
    );
  }

  // MYK9-3827: answered, with no row. Never skip the step silently; the gate blocks too.
  if (!data) {
    return (
      <DelightfulError
        variant="inline"
        message={`The ${organization} entry agreement is not set up yet, so this entry cannot be taken. Please contact myK9Show support.`}
        reset={refetch}
      />
    );
  }

  return (
    <div className="space-y-3">
      <Collapsible>
        <CollapsibleTrigger className="flex w-full items-center justify-between rounded-md border bg-muted/50 px-4 py-3 text-sm font-medium hover:bg-muted transition-colors">
          <span>{organization} Entry Agreement</span>
          <ChevronDown className="h-4 w-4" />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="mt-2 max-h-[300px] overflow-y-auto rounded-md border bg-background p-4 text-sm leading-relaxed text-muted-foreground whitespace-pre-line">
            {data.agreement_text}
          </div>
        </CollapsibleContent>
      </Collapsible>

      <div className="flex items-start gap-2">
        <Checkbox
          id="entry-agreement"
          checked={agreed}
          onCheckedChange={onAgree}
          className="mt-1"
        />
        <Label
          htmlFor="entry-agreement"
          className="text-sm text-muted-foreground cursor-pointer normal-case tracking-normal"
        >
          {isOnBehalf
            ? `The exhibitor has read and agrees to the ${organization} entry agreement above (confirmed via entry form).`
            : `I have read and agree to the ${organization} entry agreement above.`}
        </Label>
      </div>
    </div>
  );
};
