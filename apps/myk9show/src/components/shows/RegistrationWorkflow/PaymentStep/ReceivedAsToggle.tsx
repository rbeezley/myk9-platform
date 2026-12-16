import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import type { PaymentDetails } from '@/types/show-registration-types';

type ReceivedMethod = NonNullable<PaymentDetails['receivedMethod']>;

/**
 * "Received as: Cash / Check" for money a secretary records as already received.
 *
 * MYK9-677: the payments ledger and the closeout card count cash and check separately, so
 * money received names its method. MYK9-3131: a club or group payment names it too, so the
 * Financial Report shows it under Cash or Check instead of "Not recorded by method".
 */
export function ReceivedAsToggle({
  id,
  label = 'Received as',
  value,
  onChange,
}: {
  id: string;
  label?: string;
  value: PaymentDetails['receivedMethod'];
  onChange: (method: ReceivedMethod) => void;
}) {
  return (
    <div role="group" aria-labelledby={id} className="space-y-1">
      <Label id={id}>{label}</Label>
      <div className="flex gap-2">
        {(['cash', 'check'] as const).map(method => (
          <Button
            key={method}
            type="button"
            size="sm"
            className="flex-1"
            variant={value === method ? 'default' : 'outline'}
            aria-pressed={value === method}
            onClick={() => onChange(method)}
          >
            {method === 'cash' ? 'Cash' : 'Check'}
          </Button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        Required when money was received. Not needed for a $0 entry.
      </p>
    </div>
  );
}
