import { Info } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import {
  PRE_ENTRY_ONLY_LATE_ENTRY_CONFIRM,
  PRE_ENTRY_ONLY_LATE_ENTRY_NOTICE,
} from '@/features/registration/preEntryOnlyLateEntry';

interface PreEntryOnlyConfirmProps {
  confirmed: boolean;
  onConfirmedChange: (confirmed: boolean) => void;
}

/** MYK9-2644: the desk is told a closed no-day-of show records this entry as a pre-entry. */
export function PreEntryOnlyConfirm({ confirmed, onConfirmedChange }: PreEntryOnlyConfirmProps) {
  return (
    <Alert role="status">
      <Info className="h-4 w-4" />
      <AlertDescription className="space-y-3">
        <p>{PRE_ENTRY_ONLY_LATE_ENTRY_NOTICE}</p>
        <div className="flex items-center gap-2">
          <Checkbox
            id="pre-entry-only-confirm"
            checked={confirmed}
            onCheckedChange={checked => onConfirmedChange(checked === true)}
          />
          <Label htmlFor="pre-entry-only-confirm">{PRE_ENTRY_ONLY_LATE_ENTRY_CONFIRM}</Label>
        </div>
      </AlertDescription>
    </Alert>
  );
}
