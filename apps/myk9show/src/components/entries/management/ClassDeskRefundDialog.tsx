import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { formatFee } from '@/utils/format';
import {
  deskRefundErrorMessage,
  recordEntryDeskRefund,
  type DeskRefundMethod,
} from '@/features/payments/recordEntryDeskRefund';
import {
  REFUND_DECISION_APP_UPDATED_MESSAGE,
  isRefundDecisionRpcMissing,
} from '@/features/payments/denyPullRefundDecision';
import { refreshApp } from '@/services/pwa/refreshApp';

const METHODS: { value: DeskRefundMethod; label: string }[] = [
  { value: 'check', label: 'Check' },
  { value: 'cash', label: 'Cash' },
];

interface ClassDeskRefundDialogProps {
  entry: EntryManagementEntry;
  open: boolean;
  onClose: () => void;
  onRecorded: () => void;
}

/**
 * MYK9-2736: record a desk refund for ONE class from Pulls. The amount is the class fee and is
 * not editable (owner decision 2: a part refund stays on the entry form's Partial Refund). The
 * money comes out of the form's desk money; the form's other classes stay paid.
 */
export function ClassDeskRefundDialog({
  entry,
  open,
  onClose,
  onRecorded,
}: ClassDeskRefundDialogProps) {
  const [method, setMethod] = useState<DeskRefundMethod>('check');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const className = entry.classes[0]?.name;

  const record = async () => {
    setSaving(true);
    try {
      await recordEntryDeskRefund({ entryId: entry.id, amount: entry.totalFee, method, note });
      toast.success('Refund recorded');
      onRecorded();
    } catch (error) {
      if (isRefundDecisionRpcMissing(error)) {
        toast.error(REFUND_DECISION_APP_UPDATED_MESSAGE, {
          action: { label: 'Restart the app', onClick: () => void refreshApp() },
        });
        return;
      }
      toast.error(deskRefundErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={next => !next && !saving && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Record refund for this class</DialogTitle>
          <DialogDescription>
            {entry.dogName}
            {className ? ` · ${className}` : ''}. The entry form&rsquo;s other classes stay paid.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 py-2">
          <div className="text-sm">
            Refund amount:{' '}
            <span className="font-medium" data-testid="class-refund-amount">
              {formatFee(entry.totalFee)}
            </span>
            <p className="text-xs text-muted-foreground">
              The whole class fee. To keep part of it, use Partial Refund on the entry form.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`class-refund-method-${entry.id}`}>Refunded by</Label>
            <Select value={method} onValueChange={value => setMethod(value as DeskRefundMethod)}>
              <SelectTrigger id={`class-refund-method-${entry.id}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {METHODS.map(m => (
                  <SelectItem key={m.value} value={m.value}>
                    {m.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`class-refund-note-${entry.id}`}>
              Note <span className="font-normal text-muted-foreground">(optional)</span>
            </Label>
            <Input
              id={`class-refund-note-${entry.id}`}
              placeholder="e.g. check 1042 mailed"
              value={note}
              onChange={event => setNote(event.target.value)}
              disabled={saving}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={() => void record()} disabled={saving}>
            {saving ? 'Saving…' : 'Record refund'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
