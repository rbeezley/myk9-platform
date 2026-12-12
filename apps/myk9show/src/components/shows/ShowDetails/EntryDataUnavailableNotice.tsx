import { Button } from '@/components/ui/button';

/** Shown in place of entry-derived counts while they load or fail, so no false zero appears. */
export function EntryDataUnavailableNotice({
  state,
  onRetry,
}: {
  state: 'loading' | 'error';
  onRetry?: (() => void) | undefined;
}) {
  return (
    <div className="mt-4 rounded-md border border-dashed bg-muted/20 px-4 py-3 text-sm">
      <div className="font-medium text-foreground">
        {state === 'loading' ? 'Entry counts are loading.' : "Couldn't load entry counts."}
      </div>
      <p className="mt-1 text-muted-foreground">
        Entry-derived counts and Show Map are paused so this page does not show a false zero-entry
        state.
      </p>
      {state === 'error' && onRetry && (
        <Button type="button" variant="outline" size="sm" className="mt-3" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}
