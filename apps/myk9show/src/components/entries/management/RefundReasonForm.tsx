import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';

interface RefundReasonFormProps {
  entryId: string;
  reason: string;
  onReasonChange: (reason: string) => void;
  saving: boolean;
  saveLabel: string;
  onSave: () => void;
  onCancel: () => void;
}

/**
 * MYK9-2249: the reason box behind "Deny refund" (card) and, since MYK9-2736, "No refund" (desk).
 * The reason is required; the owner and handler are emailed it.
 */
export function RefundReasonForm({
  entryId,
  reason,
  onReasonChange,
  saving,
  saveLabel,
  onSave,
  onCancel,
}: RefundReasonFormProps) {
  return (
    <div className="flex w-full flex-col gap-2">
      <label htmlFor={`deny-reason-${entryId}`} className="text-sm font-medium">
        Why is there no refund?
      </label>
      <Textarea
        id={`deny-reason-${entryId}`}
        value={reason}
        onChange={event => onReasonChange(event.target.value)}
        maxLength={500}
        rows={3}
        disabled={saving}
        aria-describedby={`deny-reason-help-${entryId}`}
      />
      <p id={`deny-reason-help-${entryId}`} className="text-xs text-muted-foreground">
        The owner and handler get an email with this reason. Do not include card details.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          className="min-h-11"
          disabled={saving || reason.trim() === ''}
          onClick={onSave}
        >
          {saveLabel}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="min-h-11"
          disabled={saving}
          onClick={onCancel}
        >
          Cancel
        </Button>
      </div>
    </div>
  );
}
