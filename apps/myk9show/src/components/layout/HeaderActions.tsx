import { useLocation } from 'react-router-dom';
import { Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { isApplePlatform } from '@/components/common/shortcutKeyLabels';
import { useCurrentActions } from '@/features/actions/useCurrentActions';
import { headerShowsActions } from '@/features/actions/actionGroups';
import { ActionableBadge } from '@/features/actions/ActionableBadge';

interface HeaderActionsProps {
  /** Opens the launcher (`CommandPalette`) with the cursor in its search field. */
  onOpen: () => void;
  /** Whether the launcher is open, for `aria-expanded`. */
  open?: boolean;
  /** The launcher's key hint: "Ctrl K", or "⌘K" on a Mac (MYK9-2755). */
  shortcutHint: string;
}

/**
 * The header's one launcher trigger (MYK9-2764, owner's option C, 2026-12-04): the Search box and
 * the Actions button it replaces opened the same launcher (MYK9-2754), so they are one control.
 *
 * From `md` up it is shaped like a search field: the terracotta "Actions" label, the hint "search
 * dogs, people, or pick a task", and the Ctrl K hint. Below `md` it is a solid rounded Actions
 * button with no magnifier (owner, 2026-12-31, MYK9-3872), left of the bell. One DOM at every width; only CSS changes, so the brand wordmark
 * keeps the room `src/test/e2e/header-wordmark-fits.spec.ts` measures at 360-414px.
 *
 * The label "Actions" (MYK9-1729), "Show tools" on a show's pages (MYK9-3056), is there only when the page has actions. With none, or with only
 * Add dog off the Dogs pages (`headerShowsActions`, owner decision 2026-10-08), the trigger still
 * searches but does not promise actions: the bar loses its label and the phone button is a quiet
 * magnifier named "Search".
 */
export function HeaderActions({ onOpen, open = false, shortcutHint }: HeaderActionsProps) {
  const { groups, showToolsAttention, isShowToolsMenu } = useCurrentActions();
  const { pathname } = useLocation();
  const hasActions = headerShowsActions(
    groups,
    pathname === '/dogs' || pathname.startsWith('/dogs/')
  );

  // On a show's pages the menu is the show's tools (MYK9-3056); everywhere else it stays Actions.
  const label = isShowToolsMenu ? 'Show tools' : 'Actions';

  return (
    <Button
      type="button"
      variant={hasActions ? 'default' : 'ghost'}
      size="touch"
      onClick={onOpen}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-keyshortcuts={isApplePlatform() ? 'Meta+K' : 'Control+K'}
      className={cn(
        // header-wordmark-fits holds the phone button to 80px. Below md it shrinks and "Show tools" wraps at large text (MYK9-3344).
        'relative min-h-11 min-w-[44px] gap-[2px] whitespace-normal px-[4px] py-0 text-xs leading-tight sm:min-h-11 sm:gap-1 sm:px-3 sm:text-sm [&_svg]:size-3.5 md:min-w-11 md:whitespace-nowrap md:[&_svg]:size-4',
        // The search-field shape from md up: a quiet field with an outlined label. The page keeps its
        // one filled button for the next step (MYK9-2968).
        'md:w-full md:max-w-[32rem] md:justify-start md:gap-3 md:border md:border-border md:bg-muted/50 md:py-0 md:pl-1 md:pr-2 md:text-muted-foreground md:shadow-none md:hover:bg-muted/80 md:hover:opacity-100',
        // The phone pill: transparent top and bottom borders paint it 36px tall inside the 44px
        // tap target (MYK9-3872).
        hasActions &&
          'max-md:rounded-full max-md:border-x-0 max-md:border-y-4 max-md:border-transparent max-md:bg-clip-padding max-md:px-3',
        !hasActions && 'px-[8px] md:px-2 md:pl-3'
      )}
      data-testid="header-actions-trigger"
      data-tour="show-tools"
    >
      {/* Only the quiet trigger draws a magnifier: the word names the Actions button. */}
      {!hasActions && <Search className="h-4 w-4 shrink-0" aria-hidden="true" />}
      {/* The name comes from the content, so the attention badge's words join it. The bar looks
          like a search field, so the name says "search" too (WCAG 2.5.3): one sr-only text node
          after the visible label, which is hidden from the name (two spans would join without a
          space) and stays the first child for header-wordmark-fits.spec.ts. The hint and key
          hint are aria-hidden: the dialog's own search field says what to type. */}
      {hasActions && (
        <span
          className="md:flex md:h-8 md:items-center md:rounded-md md:border md:border-border md:bg-background md:px-3 md:font-semibold md:text-foreground"
          aria-hidden="true"
        >
          {label}
        </span>
      )}
      <span className="sr-only">{hasActions ? `${label} and search` : 'Search'}</span>
      {/* Tablet widths (md to lg) get the short hint so the bar keeps its room beside the bell, guide
          link and Help (MYK9-2995); from lg the full hint and the key hint return. */}
      <span
        className="hidden min-w-0 flex-1 truncate text-left font-normal md:inline lg:hidden"
        aria-hidden="true"
      >
        {hasActions ? 'Search or pick a task' : 'Search dogs, people, shows'}
      </span>
      <span
        className="hidden min-w-0 flex-1 truncate text-left font-normal lg:inline"
        aria-hidden="true"
      >
        {hasActions
          ? 'search dogs, people, or pick a task'
          : 'search dogs, people, shows and clubs'}
      </span>
      <kbd
        className="hidden items-center rounded border bg-background/50 px-1.5 py-0.5 font-mono text-xs text-muted-foreground lg:inline-flex"
        aria-hidden="true"
      >
        {shortcutHint}
      </kbd>
      {hasActions && showToolsAttention && (
        // Pinned to the corner so it adds no width: the compact trigger has no room to
        // give the wordmark back (header-wordmark-fits.spec.ts).
        <ActionableBadge
          {...showToolsAttention}
          className="absolute -right-1 top-0 h-5 min-w-5 justify-center px-1 py-0 text-xs"
          data-testid="header-actions-badge"
        />
      )}
    </Button>
  );
}
