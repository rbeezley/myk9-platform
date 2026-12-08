/**
 * The body of the Scores not sent list (MYK9-2011), shared by the per-show page and the
 * all-shows page (MYK9-2888) so there is one list, not two. Every row is read from this device.
 */
import { Button } from '@/components/ui/button';
import { ScoresNotSentRowCard } from './ScoresNotSentRowCard';
import { useScoresNotSent, ALL_SHOWS, type ScoresNotSentScope } from './useScoresNotSent';

export function ScoresNotSentList({ scope }: { scope: ScoresNotSentScope | undefined }) {
  const { rows, loading, readFailed, retry } = useScoresNotSent(scope);
  const unsent = rows.filter(row => row.state !== 'superseded').length;
  const refused = rows.filter(row => row.state === 'refused').length;

  return (
    <>
      <h1 className="text-xl font-semibold text-foreground">Scores not sent</h1>
      {loading ? (
        <p role="status" className="py-12 text-center text-muted-foreground">
          Reading the scores saved on this phone...
        </p>
      ) : readFailed ? (
        // Unknown is not "all sent": say so, and offer the read again.
        <div role="status" className="flex flex-col items-center gap-3 py-8 text-center">
          <p className="text-destructive">
            We could not read the scores on this phone, so we cannot say which are sent.
          </p>
          <Button type="button" variant="outline" className="min-h-11 px-4" onClick={retry}>
            Try again
          </Button>
        </div>
      ) : rows.length === 0 ? (
        <p role="status" className="py-12 text-center text-muted-foreground">
          {/* MYK9-2013: a show's list is one show's; the phone may still hold another show's. */}
          {scope === ALL_SHOWS
            ? 'Every score on this phone is sent.'
            : 'Every score for this show is sent.'}
        </p>
      ) : (
        <p role="status" className="mt-1 text-sm text-muted-foreground">
          {unsent} {unsent === 1 ? 'score is' : 'scores are'} saved on this phone and not in
          myK9Show yet
          {refused > 0 ? `, ${refused} of them refused` : ''}. Each one shows the score, so the
          secretary can enter it at the desk.
        </p>
      )}
      {!loading && rows.length > 0 && (
        <ul className="mt-4 flex flex-col gap-3">
          {rows.map(row => (
            <ScoresNotSentRowCard key={row.entryId} row={row} />
          ))}
        </ul>
      )}
    </>
  );
}
