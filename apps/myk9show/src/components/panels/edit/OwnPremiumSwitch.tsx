import { toast } from 'sonner';
import { useShowStore } from '@/store/showStore';
import { SHOW_SETTINGS_COPY } from '@/hooks/mutations/showSettingsErrorCopy';
import type { Show } from '@/types/show-types';
import { ShowSwitchRow } from './ShowSwitchRow';

/**
 * "We publish our own premium list", at the top of Edit show > Premium, where secretaries look for
 * it (MYK9-3661). Like the "This show uses…" switches it saves on its own, through the replicated
 * `updateShow` path, so a flip made offline queues and syncs.
 */
export function OwnPremiumSwitch({ showId }: { showId: string }) {
  const show = useShowStore(state => state.shows.find(candidate => candidate.id === showId));
  const updateShow = useShowStore(state => state.updateShow);

  async function setOwnPremium(next: boolean) {
    try {
      await updateShow(showId, { publishesOwnPremium: next } as Partial<Show>);
    } catch {
      toast.error(SHOW_SETTINGS_COPY.showSwitchFailed);
    }
  }

  return (
    <ShowSwitchRow
      // The row's id is what the "own premium" deep link scrolls to.
      id="show-uses-publishesOwnPremium"
      label="We publish our own premium list"
      description="Your club shares its own premium list, uploaded or linked on the show's Details tab, so myK9 stops reminding you to publish one."
      checked={show?.publishesOwnPremium ?? false}
      disabled={!show}
      onChange={next => void setOwnPremium(next)}
    />
  );
}
