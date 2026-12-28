import { HideShowConfirmDialog } from '@/components/shows/HideShowConfirmDialog';
import { Fragment } from 'react';
import { PUBLISHED_PLAIN_WORD } from '@/components/shows/showStatusWords';
import { ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { becomesPublic } from '@/features/payments/onlineEntryGate';
import {
  SHOW_STATUS_VALUES,
  getStatusDescriptor,
  getStatusSurfaceClasses,
} from '@/components/status';
import { describeStatusChange, useShowStatusChange } from './useShowStatusChange';

interface ShowStatusPillProps {
  showId: string;
  status: string;
  /** Publishing requires the club's Stripe payouts. Omitting this does NOT
   * skip the gate — publish fails closed without a club. */
  clubId?: string;
  /** MYK9-2198: opens the "Before you can publish" list (on Show Desk, MYK9-2643) when something blocks. */
  onSeeBlockers?: () => void;
  /** Render the status as plain words in a sentence (the header's status line, MYK9-1282) with a
   * real button beside it for the one change on offer (MYK9-3190), instead of a coloured pill that
   * is itself the menu. */
  plain?: boolean;
}

/**
 * The pill's label and colour come from the shared status grammar's `show` family (MYK9-929, M5),
 * so a show reads the same here as in the table. An unrecognised status shows its raw text, muted.
 */
function pillConfig(status: string): { label: string; className: string } {
  if (!(SHOW_STATUS_VALUES as readonly string[]).includes(status)) {
    return {
      label: status,
      className: 'bg-muted border border-border text-muted-foreground',
    };
  }
  return {
    label: getStatusDescriptor('show', status).label,
    className: `${getStatusSurfaceClasses('show', status)} border border-border`,
  };
}

export function ShowStatusPill({
  showId,
  status,
  clubId,
  onSeeBlockers,
  plain = false,
}: ShowStatusPillProps) {
  const {
    transitions,
    canPublish,
    online,
    blockers,
    isPending,
    handleTransition,
    hideConfirm,
    refreshBlockers,
  } = useShowStatusChange({ showId, status, clubId, onSeeBlockers });
  const config = pillConfig(status);

  if (plain) {
    const change = transitions[0];
    const word = status === 'published' ? PUBLISHED_PLAIN_WORD : config.label;
    const text = <span className="font-medium text-foreground">{word}</span>;
    // Hiding a published show lives in the show's three-dot menu (owner, MYK9-3498).
    if (!change || change.next === 'draft') return text;
    const item = describeStatusChange(status, change.next, { online, blockers });
    return (
      <span className="inline-flex max-w-full flex-wrap items-center gap-x-3 gap-y-1">
        {text}
        <Button
          type="button"
          variant="outline"
          // Wraps instead of pushing the page sideways at 150% zoom on a phone (MYK9-3277).
          className="h-auto min-h-11 max-w-full whitespace-normal px-4 py-2"
          disabled={isPending || item.disabled}
          onClick={() => void handleTransition(change.next)}
        >
          {item.label}
        </Button>
        {item.failedCheck && (
          <span className="basis-full text-sm text-muted-foreground">
            Could not check what blocks publishing. myK9Show will tell you if it refuses.
          </span>
        )}
      </span>
    );
  }

  const pill = (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${config.className}`}
    >
      {config.label}
      {transitions.length > 0 && <ChevronDown className="h-3 w-3 opacity-70" />}
    </span>
  );

  if (transitions.length === 0) {
    return pill;
  }

  return (
    <>
      <HideShowConfirmDialog {...hideConfirm} />
      <DropdownMenu
        // The list may have changed since it was last read (a premium published, dates edited);
        // opening the menu asks the server again.
        onOpenChange={open => {
          if (open && canPublish) refreshBlockers();
        }}
      >
        <DropdownMenuTrigger asChild disabled={isPending}>
          <button aria-label={config.label}>{pill}</button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {transitions.map(({ label, next }) => {
            const publishes = becomesPublic(status, next);
            if (publishes && !online) {
              // A publish started offline would wait in the mutation queue and go out on reconnect,
              // after the secretary stopped looking. Not offered.
              return (
                <DropdownMenuItem key={next} disabled>
                  Reconnect to publish.
                </DropdownMenuItem>
              );
            }
            if (publishes && blockers.state === 'checking') {
              // The list is still being read: do not offer a publish that may be refused.
              return (
                <DropdownMenuItem key={next} disabled>
                  Checking what blocks publishing…
                </DropdownMenuItem>
              );
            }
            const blocked = publishes && blockers.state === 'ready' && blockers.blockers.length > 0;
            return (
              <Fragment key={next}>
                <DropdownMenuItem onClick={() => handleTransition(next)}>
                  {blocked ? 'See what blocks publishing' : label}
                </DropdownMenuItem>
                {publishes && blockers.state === 'failed' && (
                  <p className="max-w-64 px-2 pb-2 text-sm text-muted-foreground">
                    Could not check what blocks publishing. myK9Show will tell you if it refuses.
                  </p>
                )}
              </Fragment>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
