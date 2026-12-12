import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { AttentionItem } from '@/hooks/useMyShows';
import { ReviewEntriesChoice } from './ReviewEntriesChoice';

interface AttentionNeededStripProps {
  items: AttentionItem[];
  countFailed?: boolean;
  scopeLabel?: string;
}

type Tier = NonNullable<AttentionItem['tier']>;

// Weight, not alarm (MYK9-2971): dot color AND text weight AND the Today/Coming up grouping carry
// the difference. Red is left for work that is blocked, which nothing in this strip is yet.
const DOT_CLASS: Record<Tier, string> = {
  today: 'bg-emerald-600',
  soon: 'bg-amber-500',
  later: 'bg-muted-foreground/50',
};

const TIER_RANK: Record<Tier, number> = { today: 0, soon: 1, later: 2 };

function tierOf(item: AttentionItem): Tier {
  return item.tier ?? (item.kind === 'urgent' ? 'soon' : 'later');
}

function rowId(item: AttentionItem): string {
  return `${item.showId}-${item.text}`;
}

const STORAGE_KEY = 'myk9-secretary-dashboard-attention-open';
const AUTO_COLLAPSE_AT = 4;

function getInitialOpen(itemCount: number): boolean {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === 'true') return true;
    if (stored === 'false') return false;
  } catch {
    // localStorage may be unavailable in private/SSR-like environments.
  }
  return itemCount < AUTO_COLLAPSE_AT;
}

function persistOpen(open: boolean) {
  try {
    localStorage.setItem(STORAGE_KEY, String(open));
  } catch {
    // Preference persistence is nice-to-have; the dashboard still works.
  }
}

export function AttentionNeededStrip({
  items: liveItems,
  countFailed = false,
  scopeLabel = 'across your shows',
}: AttentionNeededStripProps) {
  const contentId = useId();
  // A review card stays for the whole visit, even once its count reads zero or the list is
  // re-read: deciding the last form must not unmount the card under an Undo or an email preview
  // (MYK9-2833). Adjusted while rendering; the dashboard drops it on its next visit.
  const [pinned, setPinned] = useState<ReadonlyMap<string, AttentionItem>>(new Map());
  const liveReview = liveItems.filter(item => item.choice === 'review-entries');
  if (liveReview.some(item => !pinned.has(item.showId))) {
    setPinned(
      new Map([
        ...pinned,
        ...liveReview
          .filter(item => !pinned.has(item.showId))
          .map(item => [item.showId, item] as const),
      ])
    );
  }
  const liveIds = new Set(liveItems.map(item => item.showId + (item.choice ?? item.text)));
  const items = [
    ...liveItems,
    ...[...pinned.values()].filter(item => !liveIds.has(item.showId + (item.choice ?? item.text))),
  ];
  const [open, setOpen] = useState(() => getInitialOpen(items.length));

  if (items.length === 0 && !countFailed) return null;

  // Only what is still outstanding counts: a retained review card that has been answered does not.
  const outstanding = liveItems.length;
  const itemLabel = outstanding === 1 ? 'item' : 'items';
  const visibleCount = countFailed ? '\u2014' : String(outstanding);
  const toggleLabel = `${open ? 'Hide' : 'Show'} ${visibleCount} attention ${itemLabel}`;

  function toggleOpen() {
    setOpen(current => {
      const next = !current;
      persistOpen(next);
      return next;
    });
  }

  const groups = (['today', 'coming-up'] as const)
    .map(group => ({
      group,
      rows: items.filter(item => (tierOf(item) === 'today') === (group === 'today')),
    }))
    .filter(({ rows }) => rows.length > 0);
  // One filled action in the whole strip: the first live row that names one.
  // Chosen by urgency, not list order, so a refresh that reorders rows cannot move the fill. Only
  // today and soon rows qualify; when none does, the review card keeps the fill (it is the work).
  const mainKey = items
    .filter(item => item.actionLabel && item.choice === undefined && tierOf(item) !== 'later')
    .sort((a, b) => TIER_RANK[tierOf(a)] - TIER_RANK[tierOf(b)])[0];
  const mainRowId = mainKey ? rowId(mainKey) : null;

  return (
    <div className="mx-5 mb-4 rounded-xl border border-border bg-card overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-2.5 border-b border-border">
        <div className="min-w-0 flex-1">
          <span className="text-xs font-semibold uppercase tracking-widest text-foreground">
            Needs attention
          </span>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {visibleCount} {itemLabel} need attention {scopeLabel}
          </p>
        </div>
        <button
          type="button"
          onClick={toggleOpen}
          aria-expanded={open}
          aria-controls={contentId}
          aria-label={toggleLabel}
          className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span aria-hidden="true">{open ? 'Hide' : 'Show'}</span>
          {open ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </button>
      </div>
      <div id={contentId} hidden={!open} className={open ? 'block' : 'hidden'}>
        {groups.map(({ group, rows }) => (
          <div key={group}>
            <p className="px-4 pt-3 text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
              {group === 'today' ? 'Today' : 'Coming up'}
            </p>
            <div className="divide-y divide-border">
              {rows.map(item => {
                const tier = tierOf(item);
                const isMain = rowId(item) === mainRowId;
                const row = (
                  <Link
                    key={rowId(item)}
                    to={item.href}
                    className="flex min-h-11 items-center gap-3 px-4 py-3 hover:bg-muted/40 transition-colors"
                  >
                    <span
                      aria-hidden="true"
                      className={`h-2.5 w-2.5 shrink-0 rounded-full ${DOT_CLASS[tier]}`}
                    />
                    <div className="flex-1 min-w-0">
                      <p
                        className={`text-sm ${tier === 'later' ? 'text-muted-foreground' : 'font-semibold text-foreground'}`}
                      >
                        {item.text}
                      </p>
                      {item.showName && (
                        <p className="text-xs text-muted-foreground truncate">{item.showName}</p>
                      )}
                    </div>
                    {item.actionLabel &&
                      (isMain ? (
                        <span className="shrink-0 rounded-md bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground">
                          {item.actionLabel}
                        </span>
                      ) : (
                        <span className="shrink-0 text-xs text-muted-foreground underline">
                          {item.actionLabel}
                        </span>
                      ))}
                  </Link>
                );
                return item.choice === 'review-entries' ? (
                  <ReviewEntriesChoice
                    // Not the text: it carries the count, and a count change must not remount the card
                    // (and drop an open decision-email preview).
                    key={`${item.showId}-review-entries`}
                    showId={item.showId}
                    showName={item.showName ?? 'this show'}
                    live={liveIds.has(item.showId + (item.choice ?? item.text))}
                    fallback={row}
                    fillFirst={mainRowId === null}
                  />
                ) : (
                  row
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
