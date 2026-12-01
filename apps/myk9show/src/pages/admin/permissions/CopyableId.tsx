import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

/** An id shown in mono text with a one-click copy, for rows that lead with a name. */
export function CopyableId({ id, label }: { id: string; label: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(id);
      setState('copied');
    } catch {
      setState('failed');
    }
  };

  return (
    <span className="flex items-center gap-1">
      <span className="max-w-40 truncate font-mono text-sm text-muted-foreground" title={id}>
        {id}
      </span>
      <button
        type="button"
        onClick={() => void copy()}
        aria-label={`Copy ${label} id`}
        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted"
      >
        {state === 'copied' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
      </button>
      {state === 'failed' && (
        <span className="text-xs text-muted-foreground">Copy failed, select the id instead</span>
      )}
    </span>
  );
}
