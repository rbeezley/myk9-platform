import { Fragment, useState, type ReactNode } from 'react';
import { AlertTriangle, ChevronDown } from 'lucide-react';
import { Link } from 'react-router-dom';

import { cn } from '@/lib/utils';

import { namedWhenFolded } from './attentionKinds';
import { readAttentionOpenChoice, writeAttentionOpenChoice } from './attentionOpenChoice';
import type { CockpitAttentionKind, SecretaryCockpitAttention } from './secretaryCockpitTypes';

// Color only when it means something (MYK9-2968): red blocks the show, amber is work under way,
// and routine preparation, closeout and admin items are grey.
const CHIP_TONE: Record<CockpitAttentionKind, string> = {
  blocker: 'bg-destructive/10 text-destructive',
  'active-work': 'bg-warning/10 text-warning',
  preparation: 'border border-border bg-muted text-foreground',
  // The outline keeps a grey pill visible on a dark card, where bg-muted nearly matches it.
  closeout: 'border border-border bg-muted text-foreground',
  administrative: 'border border-border bg-muted text-foreground',
};

const CHIP_CLASS =
  'inline-flex min-h-11 items-center rounded-full px-3.5 py-2 text-xs font-semibold';

/**
 * One line of pills (layout A, owner, 2026-10-02): each names the class and
 * the problem, and opens the place to fix it. The reason is the pill's title (hover) and its
 * accessible description (touch and screen readers), where a title alone is never read.
 *
 * The heading folds the pills away (MYK9-1727). It starts open when it holds work other than
 * blockers (MYK9-3056, which supersedes the folded start of MYK9-2968), and folded with the count
 * showing when it holds only blockers or nothing. A folded strip still names every blocker, so
 * what stops the show is never hidden. The secretary's choice lasts the session; a new issue never opens it or moves the page.
 */
/**
 * Whether the strip starts open, decided once from the first items it sees and kept: a refresh
 * that clears the last item (a sent waitlist offer) must not fold the strip over its "sent" line,
 * and new work arriving later must not pop it open (MYK9-3056).
 */
export function useLatchedDefaultOpen(all: readonly SecretaryCockpitAttention[]): boolean {
  const [latched, setLatched] = useState<boolean | null>(null);
  const now = all.length > 0 ? all.some(item => item.kind !== 'blocker') : null;
  if (latched === null && now !== null) setLatched(now);
  return latched ?? now ?? false;
}

export function CockpitAttentionStrip({
  items,
  all,
  overflowCount,
  classNameById,
  onCommand,
  openChoice: openChoiceProp,
  defaultOpen: defaultOpenProp,
  onOpenChoiceChange,
  waitlist,
  waitlistPending = false,
}: {
  items: readonly SecretaryCockpitAttention[];
  all: readonly SecretaryCockpitAttention[];
  overflowCount: number;
  classNameById: ReadonlyMap<string, string>;
  onCommand: (commandId: string) => void;
  /**
   * The user's open/closed choice, held by the cockpit so it survives the strip moving between the
   * rail and the full-width slot (each is a different tree position, so local state would reset).
   */
  openChoice?: boolean | null;
  onOpenChoiceChange?: (open: boolean) => void;
  /** The latched start state, held by the cockpit so it survives the strip changing slots. */
  defaultOpen?: boolean;
  /**
   * The waitlist offer (MYK9-2834), shown inside the open strip rather than as a banner of its own
   * (owner, MYK9-2968). Folded, the strip says a spot is waiting and opens on it.
   */
  waitlist?: ReactNode;
  waitlistPending?: boolean;
}) {
  const [showAll, setShowAll] = useState(false);
  const [localChoice, setLocalChoice] = useState<boolean | null>(readAttentionOpenChoice);
  const openChoice = openChoiceProp === undefined ? localChoice : openChoiceProp;
  const setOpenChoice = (next: boolean) => {
    writeAttentionOpenChoice(next);
    (onOpenChoiceChange ?? setLocalChoice)(next);
  };
  // With no choice yet it starts open when anything besides a blocker is waiting (payments due,
  // entries to review, MYK9-3056); blockers are named even folded, so an empty strip stays folded.
  const latchedDefault = useLatchedDefaultOpen(all);
  const open = openChoice ?? defaultOpenProp ?? latchedDefault;
  const named = all.filter(namedWhenFolded);
  const blockerCount = named.length;
  const visible = open ? (showAll ? all : items) : named;

  return (
    <section
      aria-labelledby="cockpit-attention-title"
      // One line across the top of Show Desk, not a box (MYK9-2968).
      className="flex flex-wrap items-center gap-2"
    >
      <h2 id="cockpit-attention-title" className="mr-2 text-sm font-semibold">
        <button
          type="button"
          className="-mx-1 flex min-h-11 items-center gap-2 rounded-md px-1 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-expanded={open}
          aria-controls="cockpit-attention-items"
          onClick={() => setOpenChoice(!open)}
        >
          <AlertTriangle
            className={cn(
              'h-4 w-4',
              blockerCount > 0 ? 'text-destructive' : 'text-muted-foreground'
            )}
            aria-hidden="true"
          />
          Needs attention · {all.length}
          <ChevronDown
            className={cn(
              'h-4 w-4 text-muted-foreground transition-transform',
              !open && '-rotate-90'
            )}
            aria-hidden="true"
          />
        </button>
      </h2>
      <div id="cockpit-attention-items" className="contents">
        {visible.map(item => {
          const className = item.classId ? classNameById.get(item.classId) : undefined;
          const text = className ? `${className} · ${item.label}` : item.label;
          const tone = cn(CHIP_CLASS, CHIP_TONE[item.kind]);
          // A reason that only repeats the pill adds nothing to read out.
          const reasonId =
            item.reason && item.reason !== text && item.reason !== item.label
              ? `cockpit-attention-reason-${item.id}`
              : undefined;
          const reasonNote = reasonId && (
            <span id={reasonId} className="sr-only">
              {item.reason}
            </span>
          );
          // MYK9-1618: the visible text stays the count; the name also says where it goes.
          const accessibleName = item.destinationName
            ? `${text}, opens ${item.destinationName}`
            : undefined;
          if (!item.destination) {
            return (
              <Fragment key={item.id}>
                <span className={tone} title={item.reason} aria-describedby={reasonId}>
                  {text}
                </span>
                {reasonNote}
              </Fragment>
            );
          }
          if (item.destination.kind === 'href') {
            return (
              <Fragment key={item.id}>
                <Link
                  to={item.destination.href}
                  className={cn(tone, 'hover:underline')}
                  title={item.reason}
                  aria-label={accessibleName}
                  aria-describedby={reasonId}
                >
                  {text}
                </Link>
                {reasonNote}
              </Fragment>
            );
          }
          const { commandId } = item.destination;
          return (
            <Fragment key={item.id}>
              <button
                type="button"
                className={cn(tone, 'hover:underline')}
                title={item.reason}
                aria-label={accessibleName}
                aria-describedby={reasonId}
                onClick={() => onCommand(commandId)}
              >
                {text}
              </button>
              {reasonNote}
            </Fragment>
          );
        })}
        {open && overflowCount > 0 && !showAll && (
          <button
            type="button"
            className="min-h-11 text-xs font-semibold text-primary hover:underline"
            onClick={() => setShowAll(true)}
          >
            View {overflowCount} more issues
          </button>
        )}
        {!open && waitlistPending && waitlist && (
          <button
            type="button"
            // Part of the summary line, not a pill of its own (MYK9-2968, the approved mockup).
            className="min-h-11 text-sm font-medium text-primary underline-offset-4 hover:underline"
            onClick={() => setOpenChoice(true)}
          >
            A waitlist spot is open
          </button>
        )}
        {/* Mounted while folded too, so a sent offer's confirmation survives a fold (MYK9-2968). */}
        {waitlist && (
          <div className="basis-full empty:hidden" hidden={!open}>
            {waitlist}
          </div>
        )}
      </div>
    </section>
  );
}
