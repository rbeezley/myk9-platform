import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';

// INTENT: The pre-flight checklist exists to pre-answer the SSN fear and
// prevent mid-form abandonment by non-technical club treasurers. Do not
// collapse the connect button into a direct redirect — the treasurer must see
// what they'll need BEFORE leaving for Stripe's hosted form.
//
// MYK9-1954: the one question the app cannot answer itself comes first, because
// it changes what Stripe asks. Its answer pre-fills the club's business type on
// Stripe's pages, so the treasurer does not have to choose one there.

type EinAnswer = 'yes' | 'no';

const WITH_EIN_ITEMS = [
  'Your club’s tax ID number, called an EIN (it’s on the club’s tax paperwork)',
  'The club’s legal name and mailing address',
  'One of the club’s checks, so you can use the club’s bank account, not a personal one',
  'The treasurer’s name, date of birth, home address, and the last 4 digits of their Social Security number',
];

const WITHOUT_EIN_ITEMS = [
  'A check for the bank account the club’s entry fees should go to',
  'Your name, date of birth, home address, and the last 4 digits of your Social Security number',
];

interface ConnectBankChecklistProps {
  isStarting: boolean;
  onContinue: (hasEin: boolean) => void;
  /** Every change of answer, so a retry elsewhere on the card sends the answer shown now. */
  onAnswerChange: (hasEin: boolean) => void;
  onCancel: () => void;
}

export function ConnectBankChecklist({
  isStarting,
  onContinue,
  onAnswerChange,
  onCancel,
}: ConnectBankChecklistProps) {
  const [answer, setAnswer] = useState<EinAnswer | null>(null);
  const id = useId();
  const questionId = `${id}-ein-question`;
  const items = answer === 'no' ? WITHOUT_EIN_ITEMS : WITH_EIN_ITEMS;

  return (
    <div className="space-y-4 rounded-lg border p-4">
      <fieldset className="space-y-2">
        <legend id={questionId} className="font-medium">
          Does your club have its own tax ID number (EIN)?
        </legend>
        <RadioGroup
          aria-labelledby={questionId}
          value={answer ?? undefined}
          onValueChange={(value: EinAnswer) => {
            setAnswer(value);
            onAnswerChange(value === 'yes');
          }}
        >
          <div className="flex items-center space-x-2">
            <RadioGroupItem value="yes" id={`${id}-ein-yes`} />
            <Label htmlFor={`${id}-ein-yes`}>Yes, the club has an EIN</Label>
          </div>
          <div className="flex items-center space-x-2">
            <RadioGroupItem value="no" id={`${id}-ein-no`} />
            <Label htmlFor={`${id}-ein-no`}>No, the club doesn’t have one</Label>
          </div>
        </RadioGroup>
        <p className="text-sm text-muted-foreground">
          An EIN is the nine-digit number the IRS gives an organization, like 12-3456789. If you are
          not sure, check the club’s tax paperwork or ask your club’s officers.
        </p>
      </fieldset>

      {answer === 'no' && (
        <div className="space-y-2 rounded-md bg-muted/50 p-3 text-sm">
          <p>
            You can still be paid. Without an EIN, Stripe sets the account up in your own name,
            using your Social Security number, and entry fees go to whichever bank account you
            enter.
          </p>
          <p className="text-muted-foreground">
            Most clubs prefer to keep club money under the club’s own tax ID. Getting an EIN is free
            and takes a few minutes on the IRS website (search for “apply for an EIN online”). If
            you get one first, come back and choose Yes.
          </p>
        </div>
      )}

      <div>
        <h3 className="font-medium">Before you start, have these ready:</h3>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
          {items.map(item => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>

      <p className="text-sm text-muted-foreground">
        Stripe is required by federal banking law to verify the identity of the person opening the
        account. myK9Show never sees or stores this information.
      </p>
      <p className="text-sm text-muted-foreground">
        This takes about 10 minutes. You can safely stop and resume later.
      </p>
      <div className="flex gap-2">
        <Button
          onClick={() => answer && onContinue(answer === 'yes')}
          disabled={!answer || isStarting}
        >
          {isStarting ? 'Opening Stripe' : 'Continue to Stripe'}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Not now
        </Button>
      </div>
    </div>
  );
}
