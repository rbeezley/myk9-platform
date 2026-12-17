import { useRef } from 'react';
import { Download, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { useUnsentWork } from '@/hooks/useUnsentWork';
import { useOwnUnsentCount, useUnsentCopy } from './useUnsentCopy';

/** Save and load a copy of unsent work, in Saved data on the Account page (MYK9-3136). */
export function UnsentCopyPanel() {
  const unsent = useUnsentWork();
  const { save, load, busy, message, canUse, accountId } = useUnsentCopy();
  const fileInput = useRef<HTMLInputElement>(null);
  const waiting = useOwnUnsentCount(accountId, unsent.total);
  if (!canUse) return null;
  return (
    <div className="space-y-3">
      <div className="space-y-0.5">
        <Label className="font-medium">Copy of unsent work</Label>
        <div className="text-sm text-muted-foreground">
          {waiting > 0
            ? `${waiting === 1 ? '1 change has' : `${waiting} changes have`} not been sent yet. Save a copy to a folder or USB stick in case this laptop is lost before it reconnects.`
            : 'Nothing is waiting to be sent. If this laptop lost changes before they were sent, load the copy you saved, here or on another laptop signed in to the same account.'}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {waiting > 0 && (
          <Button variant="outline" size="lg" onClick={() => void save()} disabled={busy}>
            <Download className="h-4 w-4" aria-hidden />
            Save a copy
          </Button>
        )}
        <Button
          variant="outline"
          size="lg"
          onClick={() => fileInput.current?.click()}
          disabled={busy}
        >
          <Upload className="h-4 w-4" aria-hidden />
          Load a saved copy
        </Button>
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json"
          className="sr-only"
          aria-label="Saved copy file"
          tabIndex={-1}
          onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void load(file);
          }}
        />
      </div>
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
