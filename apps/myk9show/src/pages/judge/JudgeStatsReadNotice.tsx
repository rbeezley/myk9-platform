import { Button } from '@/components/ui/button';

/** Says that My Stats figures are missing or old, with one way to ask again (MYK9-3523). */
export function JudgeStatsReadNotice({ stale, onRetry }: { stale: boolean; onRetry: () => void }) {
  const problem = stale
    ? "Couldn't refresh your stats. Showing what loaded last."
    : "Couldn't load your stats.";

  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/30 bg-warning/10 p-4"
    >
      <p>{problem} Check your connection and try again.</p>
      <Button variant="outline" className="min-h-11" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}

export function JudgeStatsUnavailable() {
  return <p className="text-center py-8 text-muted-foreground">Couldn't load this.</p>;
}
