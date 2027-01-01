import { ChevronDown } from 'lucide-react';
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from '@/components/ui/collapsible';
import { Skeleton } from '@/components/ui/skeleton';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import DelightfulError from '@/components/ui/DelightfulError';
import { useOrganizationAgreement } from '@/hooks/queries/useOrganizationAgreement';
import { ENTRY_AGREEMENT_ROW_ID, type EntryAgreementSectionProps } from './types';

export const EntryAgreementSection = ({
  organization,
  agreed,
  onAgree,
  isOnBehalf = false,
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

  // INTENT: the box always starts unticked. A secretary keying a paper form ticks it after
  // checking the signature, because the tick is saved as their confirmation (MYK9-3844).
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

      <div id={ENTRY_AGREEMENT_ROW_ID} className="flex items-start gap-2">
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
