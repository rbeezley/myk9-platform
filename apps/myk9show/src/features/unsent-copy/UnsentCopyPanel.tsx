import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { useUnsentWork } from '@/hooks/useUnsentWork';
import { useOwnUnsentCount, useUnsentCopy } from './useUnsentCopy';

/** Save a copy of unsent work, in Saved data on the Account page (MYK9-3136). */
export function UnsentCopyPanel() {
  const unsent = useUnsentWork();
  const { save, busy, message, canUse, accountId } = useUnsentCopy();
  const waiting = useOwnUnsentCount(accountId, unsent);
  if (!canUse) return null;
  return (
    <div className="space-y-3">
      <div className="space-y-0.5">
        <Label className="font-medium">Copy of unsent work</Label>
        <div className="text-sm text-muted-foreground">
          {waiting > 0
            ? `${waiting === 1 ? '1 change has' : `${waiting} changes have`} not been sent yet. Save a copy to a folder or USB stick in case this laptop is lost before it reconnects.`
            : 'Nothing is waiting to be sent, so there is nothing to save.'}
        </div>
      </div>
      {waiting > 0 && (
        <Button variant="outline" size="lg" onClick={() => void save()} disabled={busy}>
          <Download className="h-4 w-4" aria-hidden />
          Save a copy
        </Button>
      )}
      {message && (
        <p
          role="status"
          className={`text-sm font-medium ${message.tone === 'problem' ? 'text-destructive' : 'text-muted-foreground'}`}
        >
          {message.text}
        </p>
      )}
    </div>
  );
}
