import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';

interface EntriesClosedNoticeProps {
  notYetOpen: boolean;
  reason: string | null | undefined;
  recoveryHref: string;
  /** Set when staff are held because the show is closed out (MYK9-2622): link back to the show. */
  closedShowHref?: string | undefined;
  exitLabel: string;
  onExit: () => void;
  /** MYK9-3065: the show took day-of entries, so a late scan of its QR code lands here; say what that means. */
  dayOfEntries?: boolean | undefined;
  /** MYK9-3091: a draw show between its draw period end and its draw; entries reopen after it. */
  drawPending?: boolean | undefined;
}

/** The wizard's body when the show is not taking entries: say why and offer the two ways out. */
export function EntriesClosedNotice({
  notYetOpen,
  reason,
  recoveryHref,
  closedShowHref,
  exitLabel,
  onExit,
  dayOfEntries = false,
  drawPending = false,
}: EntriesClosedNoticeProps) {
  if (closedShowHref) {
    return (
      <div className="mx-auto max-w-2xl rounded-xl border border-border bg-muted/30 p-6 text-center">
        <h3 className="text-2xl font-semibold text-foreground">{reason}</h3>
        <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
          <Button asChild className="min-h-[44px]">
            <Link to={closedShowHref} target="_blank" rel="noopener noreferrer">
              Back to the show
            </Link>
          </Button>
          <Button variant="outline" className="min-h-[44px]" onClick={onExit}>
            {exitLabel}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-2xl rounded-xl border border-border bg-muted/30 p-6 text-center">
      <p className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
        {drawPending ? 'Draw period ended' : notYetOpen ? 'Entries not open yet' : 'Entries closed'}
      </p>
      <h3 className="mt-2 text-2xl font-semibold text-foreground">
        {drawPending
          ? 'The draw for this show has not run yet.'
          : notYetOpen
            ? 'This show is not accepting online entries yet.'
            : 'This show is no longer accepting normal online entries.'}
      </h3>
      <p className="mt-3 text-sm leading-6 text-muted-foreground">
        {reason ?? 'Contact the show secretary if you need help with a late entry or a change.'}
      </p>
      {dayOfEntries && !notYetOpen && !drawPending && (
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          This show took day-of entries until its published close. That time has passed, so the
          entry form can no longer take your entry. Message the show secretary if you still need
          help.
        </p>
      )}
      <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
        <Button asChild className="min-h-[44px]">
          <Link to={recoveryHref} target="_blank" rel="noopener noreferrer">
            Message the show secretary
          </Link>
        </Button>
        <Button variant="outline" className="min-h-[44px]" onClick={onExit}>
          {exitLabel}
        </Button>
      </div>
    </div>
  );
}
