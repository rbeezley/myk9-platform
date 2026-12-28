import { useState } from 'react';
import { toast } from 'sonner';
import { useShowStore } from '@/store/showStore';
import { SHOW_SETTINGS_COPY } from '@/hooks/mutations/showSettingsErrorCopy';
import type { Show } from '@/types/show-types';
import { ShowSwitchRow } from './ShowSwitchRow';
import { useStagedCard } from './stagedCards';

/**
 * "We publish our own premium list", at the top of Edit show > Premium, where secretaries look for
 * it (MYK9-3661). Like the "This show uses…" switches it is written by Save Changes, through the
 * replicated `updateShow` path, so a save made offline queues and syncs.
 */
export function OwnPremiumSwitch({ showId }: { showId: string }) {
  const show = useShowStore(state => state.shows.find(candidate => candidate.id === showId));
  const updateShow = useShowStore(state => state.updateShow);
  const [draft, setDraft] = useState<boolean | null>(null);
  const saved = show?.publishesOwnPremium ?? false;
  const checked = draft ?? saved;

  const { cardRef } = useStagedCard({
    dirty: !!show && checked !== saved,
    label: 'Our own premium list',
    save: async () => {
      try {
        await updateShow(showId, { publishesOwnPremium: checked } as Partial<Show>);
        setDraft(null);
      } catch (error) {
        toast.error(SHOW_SETTINGS_COPY.showSwitchFailed);
        throw error;
      }
    },
  });

  return (
    <div ref={cardRef}>
      <ShowSwitchRow
        // The row's id is what the "own premium" deep link scrolls to.
        id="show-uses-publishesOwnPremium"
        label="We publish our own premium list"
        description="Your club shares its own premium list, uploaded or linked on the show's Details tab, so myK9 stops reminding you to publish one."
        checked={checked}
        disabled={!show}
        onChange={setDraft}
      />
    </div>
  );
}
