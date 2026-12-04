import { useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useCurrentActions } from '@/features/actions/useCurrentActions';
import { headerShowsActions } from '@/features/actions/actionGroups';
import { ActionableBadge } from '@/features/actions/ActionableBadge';

interface HeaderActionsProps {
  /** Opens the launcher on this page's actions (`CommandPalette`, browse mode). */
  onOpen: () => void;
  /** Whether the launcher is open, for `aria-expanded`. */
  open?: boolean;
}

/**
 * The Actions button, in the app header left of the notifications bell, the same spot on every
 * page and at 375px (Richard, 2026-09-17: "one place to go... always visible").
 *
 * It opens the one launcher on the current page's actions (MYK9-2754); the dropdown it used to
 * hold is gone, so the button, the Search box and Ctrl K all open the same panel. The list is
 * whatever `useCurrentActions` resolves for the route. An empty list HIDES the button -- a
 * permanently disabled control would be a promise the app cannot keep. So does a list whose only
 * item is Add dog (`headerShowsActions`): on a phone that button cost an exhibitor's wordmark its room.
 *
 * The trigger always carries the written label "Actions", at every width (MYK9-1729). Below `sm`
 * it is the compact form (14px label, tight padding) so the brand wordmark still keeps the room it
 * needs at 360-414px (`src/test/e2e/header-wordmark-fits.spec.ts` measures it).
 *
 * The trigger is the solid primary fill, the shared `default` button variant
 * (owner decision 2026-10-20, MYK9-1268): a grey outline did not stand out.
 */
export function HeaderActions({ onOpen, open = false }: HeaderActionsProps) {
  const { groups, showToolsAttention } = useCurrentActions();
  const { pathname } = useLocation();

  if (!headerShowsActions(groups, pathname === '/dogs' || pathname.startsWith('/dogs/')))
    return null;

  return (
    <Button
      type="button"
      variant="default"
      size="touch"
      onClick={onOpen}
      aria-haspopup="dialog"
      aria-expanded={open}
      className="relative min-w-11 px-1 text-xs sm:min-h-11 sm:gap-1 sm:px-3 sm:text-sm"
      data-testid="header-actions-trigger"
    >
      <span>Actions</span>
      {showToolsAttention && (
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
