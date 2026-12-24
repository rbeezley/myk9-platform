/**
 * A posted result as My Shows writes it, with its Official or Preliminary tag, so every place
 * that shows one (Results, Finished today) marks a not-yet-final score the same way.
 *
 * @module MyEntriesPage/modules/OwnResultText
 */

export function OwnResultText({ text, official }: { text: string; official: boolean }) {
  return (
    <p className="flex flex-wrap items-center gap-2 text-sm">
      <span className="font-medium tabular-nums text-foreground">{text}</span>
      <span
        className={
          official
            ? 'rounded border border-border px-1.5 py-0.5 text-muted-foreground'
            : 'rounded border border-warning/40 bg-warning/10 px-1.5 py-0.5 text-foreground'
        }
      >
        {official ? 'Official' : 'Preliminary'}
      </span>
    </p>
  );
}
