import { useMemo } from 'react';

import { usePremiumRequirements } from '@/features/premium/usePremiumRequirements';
import type { PremiumRequirementItem } from '@/features/premium/premiumRequirements';
import type { RegistryId } from '@/features/registries';
import { resolveShowUses } from '@/features/show-workbench/showUses';
import { useShowWithLiveUses } from '@/features/show-workbench/useShowWithLiveUses';
import type { ShowMapClassInput, ShowMapTrialInput } from '@/features/show-map/showMapTypes';
import type { ShowJudgeAssignment } from '@/types/judge-types';
import type { Show } from '@/types/show-types';

import { countPublishAttention, withoutServerOwnedFacts } from './publishAttention';
import { usePublishBlockers, type PublishBlockersState } from './usePublishBlockers';

export interface PublishAttention {
  /** The show with its live "uses" (own premium list) applied. */
  show: Show;
  isDraft: boolean;
  /** The server's blockers; only a draft asks, so a public show reads `ready` and empty. */
  required: PublishBlockersState;
  /** The registry's premium facts still empty (warn only). */
  registryItems: readonly PremiumRequirementItem[];
  registry: RegistryId | null;
  /** The registry check is still reading (not failed): callers may say "checking". */
  registryChecking: boolean;
  /** Rows on the Needs Attention tab, both kinds. A floor when `unread`. */
  count: number;
  unread: boolean;
}

/**
 * MYK9-3285: the two lists Show Desk's "Before you publish" box used to hold, read once for the
 * Needs Attention page and for Show Desk's tab count. The reads are the box's own (same query
 * keys), so the two pages share one request each.
 */
export function usePublishAttention({
  show: routeShow,
  trials,
  classes,
  judges,
  enabled,
  scheduleUnread = false,
  scheduleFailed = false,
}: {
  show: Show;
  trials: ShowMapTrialInput[];
  classes: ShowMapClassInput[];
  /** The show's judge roster; absent leaves judge requirements unchecked. */
  judges: ReadonlyArray<ShowJudgeAssignment> | undefined;
  /** Manager-only: nothing is read for anyone else. */
  enabled: boolean;
  /**
   * The schedule (trials, classes) is not a confirmed read yet. The registry list waits for it
   * whole: trials and classes decide several facts directly and, for ASCA, which club template
   * (awards, vet, hotels) applies, so no part of it is trusted until the schedule is.
   */
  scheduleUnread?: boolean | undefined;
  /**
   * The schedule read failed (or is paused offline) rather than being on its way: the registry
   * list stays unread, but it is no longer "checking", so the count publishes a floor or "?".
   */
  scheduleFailed?: boolean | undefined;
}): PublishAttention {
  const show = useShowWithLiveUses(routeShow);
  const premium = usePremiumRequirements(
    show,
    trials,
    classes,
    judges ?? null,
    enabled && !resolveShowUses(show).publishesOwnPremium
  );
  const isDraft = enabled && show.status === 'draft';
  const required = usePublishBlockers(show.id, isDraft);
  const registryChecking =
    enabled && (premium.loading === true || (scheduleUnread && !scheduleFailed));
  const registryUnread =
    enabled && (premium.loading === true || premium.incomplete === true || scheduleUnread);
  // One object per change of what it holds, so callers can memoize on it.
  return useMemo(() => {
    const registryItems =
      enabled && !scheduleUnread ? withoutServerOwnedFacts(premium.items, isDraft) : [];
    const { count, unread } = countPublishAttention({
      isDraft,
      required,
      registryItemCount: registryItems.length,
      registryUnread,
    });
    return {
      show,
      isDraft,
      required,
      registryItems,
      registry: premium.registry,
      registryChecking,
      count,
      unread,
    };
  }, [
    enabled,
    isDraft,
    premium.items,
    premium.registry,
    registryChecking,
    registryUnread,
    required,
    scheduleUnread,
    show,
  ]);
}
