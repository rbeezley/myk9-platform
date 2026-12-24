import { HideShowConfirmDialog } from '@/components/shows/HideShowConfirmDialog';
import { Download, Eye, Flag, Globe, Pencil, Plus } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { RowActionMenu, type RowAction } from '@/components/ui/RowActionMenu';
import { buildShowToolsCatalogue } from '@/features/actions/showToolsCatalogue';
import { useShowLifeFacts } from '@/features/actions/useShowLifeFacts';
import { PREMIUM_DOWNLOAD_LABEL } from '@/features/_shared/landing/PremiumDownloadSection';
import { isPremiumFilePublished, openPublishedPremium } from '@/features/premium/usePublishInfo';
import { getPublishRequirementsHref } from '@/features/publishing/publishAttention';
import { getShowPreviewHref } from '@/components/shows/showPreviewRoutes';
import { describeStatusChange, useShowStatusChange } from '@/components/shows/useShowStatusChange';
import { useShowManageScope } from '@/hooks/useShowManageScope';
import type { Show } from '@/types/show-types';

const PREMIUM_OPEN_FAILED =
  'The premium could not be opened. Allow pop-ups for this site, or try again.';

/** The show's own premium link, when the club shares one instead of a generated PDF (MYK9-2054). */
function ownPremiumLink(show: Show): string | null {
  return show.publishesOwnPremium &&
    show.ownPremiumLink &&
    /^https?:\/\//i.test(show.ownPremiumLink)
    ? show.ownPremiumLink
    : null;
}

/**
 * The show heading's menu on every show tab (MYK9-3284; owner, 2026-12-20, relaxing MYK9-1063 for
 * shows only; every tab since 2026-12-23, MYK9-3428), like the trial and class menus. Every item is a door to an action that already exists:
 * Edit show details, Add trial and Close the show are the Show tools rows themselves (same wording,
 * links and gates), Publish or Hide is the status change (Hide is offered only here, MYK9-3498), Preview and the premium are the
 * Entry status card's and the public page's. Delete stays in the edit panel's footer, as for trials.
 */
export function ShowHeadingMenu({ show, onEditShow }: { show: Show; onEditShow: () => void }) {
  const navigate = useNavigate();
  const location = useLocation();
  const scope = useShowManageScope(show.id);
  const { showStatus, showStarted } = useShowLifeFacts(show.id, show);
  const change = useShowStatusChange({
    showId: show.id,
    status: show.status,
    clubId: show.clubId,
    onSeeBlockers: () => navigate(getPublishRequirementsHref(show.id)),
  });
  if (!scope.canManage) return null;

  const tools = buildShowToolsCatalogue(
    show.id,
    { showHome: true, shellMounted: true },
    { canOperateShow: scope.canOperate, showStatus, showStarted }
  );
  const tool = (id: string) => tools.find(action => action.id === id);
  const editLabel = tool('show-settings')?.label ?? 'Edit show details';
  const addTrial = tool('show-add-new-trial');
  const closeShow = tool('show-close-out');

  const next = change.transitions[0]?.next;
  const statusItem = next
    ? describeStatusChange(show.status, next, { online: change.online, blockers: change.blockers })
    : null;

  const ownLink = ownPremiumLink(show);
  const hasPremium =
    !!ownLink ||
    isPremiumFilePublished({
      path: show.publishedPremiumPath,
      url: show.publishedPremiumUrl,
      at: show.publishedPremiumAt,
    });
  const openPremium = async () => {
    if (ownLink) {
      // No `noopener` feature: with it, window.open returns null even when the tab opens, and a
      // blocked pop-up could not be told apart. The opener is cut by hand instead.
      const tab = window.open(ownLink, '_blank');
      if (tab) tab.opener = null;
      else toast.error(PREMIUM_OPEN_FAILED);
      return;
    }
    if (!(await openPublishedPremium(show.id))) toast.error(PREMIUM_OPEN_FAILED);
  };

  const actions: RowAction[] = [
    { id: 'show-edit', label: editLabel, icon: <Pencil />, onSelect: onEditShow },
    {
      id: 'show-add-trial',
      label: addTrial?.label ?? 'Add trial',
      icon: <Plus />,
      hidden: !addTrial?.href,
      onSelect: () => addTrial?.href && navigate(addTrial.href),
    },
    {
      id: 'show-preview',
      label: 'Preview as exhibitor',
      icon: <Eye />,
      onSelect: () => navigate(getShowPreviewHref(show.id, location.pathname)),
    },
    {
      id: 'show-status-change',
      label: statusItem?.label ?? '',
      icon: <Globe />,
      hidden: !statusItem || !next,
      disabled: change.isPending || !!statusItem?.disabled,
      ...(statusItem?.failedCheck
        ? { description: 'Could not check what blocks publishing.' }
        : {}),
      onSelect: () => next && void change.handleTransition(next),
    },
    {
      id: 'show-premium',
      label: PREMIUM_DOWNLOAD_LABEL,
      icon: <Download />,
      hidden: !hasPremium,
      onSelect: () => void openPremium(),
    },
    {
      // Kept apart from the routine items, as in Show tools.
      id: 'show-close',
      label: closeShow?.label ?? 'Close the show',
      icon: <Flag />,
      hidden: !closeShow?.href,
      separatorBefore: true,
      onSelect: () => closeShow?.href && navigate(closeShow.href),
    },
  ];

  return (
    <div className="ml-auto shrink-0" data-testid="show-heading-menu">
      <RowActionMenu
        actions={actions}
        size="touch"
        contentClassName="w-60"
        label={`Show actions for ${show.name || 'this show'}`}
        // The blocker list may have changed since it was read; opening asks again, as the pill does.
        onOpenChange={open => {
          if (open && change.canPublish) change.refreshBlockers();
        }}
      />
      <HideShowConfirmDialog {...change.hideConfirm} />
    </div>
  );
}
