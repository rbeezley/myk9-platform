/** Under Start after a scan: what the code opens, and the way out if it is the wrong packet. */
export function ScannedJudgeNote({
  name,
  onChangeCode,
  joining,
}: {
  name: string;
  onChangeCode: () => void;
  /** The join already sent cannot be called back, so the code cannot change under it. */
  joining: boolean;
}) {
  return (
    <div className="mt-3 text-center text-sm text-muted-foreground">
      <p>Opens {name}’s classes only.</p>
      <button
        type="button"
        onClick={onChangeCode}
        disabled={joining}
        className="min-h-11 text-primary hover:underline focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50"
      >
        Not this judge? Enter a different code
      </button>
    </div>
  );
}
