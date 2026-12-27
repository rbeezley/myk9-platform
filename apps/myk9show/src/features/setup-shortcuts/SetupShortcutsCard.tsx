import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';

import { Button } from '@/components/ui/button';
import { useShowLifeFacts } from '@/features/actions/useShowLifeFacts';
import { useShowOfficials } from '@/hooks/queries/useShowOfficials';
import { useShowStore } from '@/store/showStore';
import type { Show } from '@/types/show-types';

import { SETUP_CARD_PARAM } from './setupShortcutNames';
import { buildSetupShortcuts, type SetupShortcut } from './setupShortcuts';

const storageKey = (showId: string) => `myk9.setup-card.${showId}`;

// Storage can be unavailable (private mode); the card then just follows its default.
function readChoice(showId: string): boolean | null {
  try {
    const saved = window.localStorage.getItem(storageKey(showId));
    return saved === null ? null : saved === 'open';
  } catch {
    return null;
  }
}

function saveChoice(showId: string, open: boolean) {
  try {
    window.localStorage.setItem(storageKey(showId), open ? 'open' : 'closed');
  } catch {
    // Kept for this visit only.
  }
}

interface SetupShortcutsCardProps {
  show: Show;
  trialCount: number;
  classCount: number;
  judgeCount: number | undefined;
}

// INTENT: MYK9-3656. A first-time secretary could not find where to add a judge or set a limit
// (the tabs inside Edit show details are too hidden). Every item here is a link to the control that
// already owns the setting; this card never edits anything itself.
export function SetupShortcutsCard({ show, ...counts }: SetupShortcutsCardProps) {
  // The replica row first, so a saved change shows at once.
  const stored = useShowStore(state => state.shows.find(candidate => candidate.id === show.id));
  const current = stored ? { ...show, ...stored } : show;
  const { showStatus, showStarted } = useShowLifeFacts(show.id, show);
  const officials = useShowOfficials(show.id).data;
  const [choice, setChoice] = useState(() => ({ showId: show.id, open: readChoice(show.id) }));
  const chosen = choice.showId === show.id ? choice.open : readChoice(show.id);
  // Once the show is under way the schedule is the work, so it starts folded.
  const over = showStarted === true || showStatus === 'completed' || showStatus === 'cancelled';
  const open = chosen ?? !over;
  const toggle = () => {
    saveChoice(show.id, !open);
    setChoice({ showId: show.id, open: !open });
  };

  // Show tools' "Set up your show" row: open (and bring into view) even when it was hidden.
  const [searchParams, setSearchParams] = useSearchParams();
  const asked = searchParams.get(SETUP_CARD_PARAM) === 'open';
  const sectionRef = useRef<HTMLElement>(null);
  // Adjusted during render, so the card stays open once the parameter is stripped below.
  if (asked && !(choice.showId === show.id && choice.open === true)) {
    setChoice({ showId: show.id, open: true });
  }
  useEffect(() => {
    if (!asked) return;
    saveChoice(show.id, true);
    sectionRef.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
    const next = new URLSearchParams(searchParams);
    next.delete(SETUP_CARD_PARAM);
    setSearchParams(next, { replace: true });
  }, [asked, searchParams, setSearchParams, show.id]);

  const { search } = useLocation();
  // Keep the desk's own day and focus while the Edit panel opens over it.
  const target = (item: SetupShortcut) => {
    if (!item.to.startsWith('?')) return item.to;
    const params = new URLSearchParams(search);
    new URLSearchParams(item.to).forEach((value, key) => params.set(key, value));
    return { search: `?${params.toString()}` };
  };

  const items = buildSetupShortcuts({
    ...counts,
    show: current,
    officials: officials && {
      hasSecretary: officials.secretaries.length > 0,
      hasChair: officials.chairmen.length > 0,
    },
  });

  return (
    <section
      ref={sectionRef}
      className="scroll-mt-24 overflow-hidden rounded-xl border-2 border-primary/60 bg-card"
      aria-labelledby="setup-shortcuts-title"
      data-testid="setup-shortcuts"
    >
      <div className="flex items-center justify-between gap-3 px-4 py-2">
        <h2 id="setup-shortcuts-title" className="text-base font-semibold">
          Set up your show
        </h2>
        <Button
          type="button"
          variant="ghost"
          className="min-h-[44px] text-primary"
          aria-expanded={open}
          onClick={toggle}
        >
          {open ? 'Hide' : 'Show'}
        </Button>
      </div>
      {open && (
        // The 1px gap over the border colour draws the dividers at every column count.
        <ul className="grid gap-px border-t bg-border sm:grid-cols-2 xl:grid-cols-4">
          {items.map(item => (
            <li key={item.id} className="min-w-0 bg-card">
              <Link
                to={target(item)}
                className="flex min-h-[44px] items-center justify-between gap-3 px-4 py-3 hover:bg-muted/50 sm:flex-col sm:items-start sm:gap-1"
              >
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">{item.name}</span>
                  <span className="block break-words text-sm text-muted-foreground">
                    {item.value}
                  </span>
                </span>
                <span className="shrink-0 text-sm font-semibold text-primary underline">
                  {item.action}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
