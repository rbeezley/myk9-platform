import { Download } from 'lucide-react';
import { useUnsentWork } from '@/hooks/useUnsentWork';
import { useOnlineStatus } from '@/lib/networkUtils';
import { useOwnUnsentCount, useUnsentCopy } from './useUnsentCopy';

/**
 * Save a copy of the changes this laptop has not sent yet (MYK9-3136). In the show header it
 * appears only while the laptop is without internet or a change was refused, so a secretary who
 * is online and sending never sees it.
 */
export function SaveUnsentCopyButton() {
  const unsent = useUnsentWork();
  const isOnline = useOnlineStatus();
  const { save, busy, message, canUse, accountId } = useUnsentCopy();
  const own = useOwnUnsentCount(accountId, unsent.total);
  if (!canUse || own === 0 || !(!isOnline || unsent.refusedCount > 0)) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() => void save()}
        disabled={busy}
        className="inline-flex min-h-11 items-center gap-2 rounded-md border border-input bg-background px-3 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-70"
      >
        <Download className="h-4 w-4" aria-hidden />
        {busy ? 'Saving…' : 'Save a copy of unsent work'}
      </button>
      {message && (
        <span
          role="status"
          className={`text-sm ${message.tone === 'problem' ? 'text-destructive' : 'text-muted-foreground'}`}
        >
          {message.text}
        </span>
      )}
    </span>
  );
}
