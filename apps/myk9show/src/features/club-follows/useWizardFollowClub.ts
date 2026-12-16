import { useCallback, useState } from 'react';
import { useDirectoryViewer } from '@/hooks/useDirectoryViewer';
import { recordClubFollowIntent } from './clubFollowApi';
import { useClubFollowState } from './useClubFollow';

export interface WizardFollowClub {
  /** Whether the box shows: a signed-in exhibitor, a club that takes followers, not following yet. */
  visible: boolean;
  /** Pre-ticked (Richard, 2026-12-15); she can untick it. */
  checked: boolean;
  setChecked: (checked: boolean) => void;
  /**
   * Tell the server her choice for this show, just before she submits. The server follows the club only
   * once one of her entries exists, so nothing here can follow too early or be lost to a redirect. Never
   * throws and never waits long: a nicety must not slow or fail an entry.
   */
  record: () => Promise<void>;
}

/** The longest a submit waits for the tick to reach the server. */
export const FOLLOW_TICK_WAIT_MS = 2000;

/**
 * MYK9-3111: "Follow this club for new trials" on the exhibitor's payment step. Staff keying an entry
 * for someone else (`enabled` false) never follow on her behalf.
 */
export function useWizardFollowClub({
  clubId,
  showId,
  enabled,
}: {
  clubId: string | undefined;
  showId: string | undefined;
  enabled: boolean;
}): WizardFollowClub {
  const { isSignedIn } = useDirectoryViewer();
  const active = enabled && isSignedIn && Boolean(clubId) && Boolean(showId);
  const { data } = useClubFollowState(clubId ?? '', active);
  const [checked, setChecked] = useState(true);
  const visible = active && data?.enabled === true && data.following === false;

  const record = useCallback(async () => {
    if (!visible || !showId) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        recordClubFollowIntent(showId, checked),
        new Promise<void>(resolve => {
          timer = setTimeout(resolve, FOLLOW_TICK_WAIT_MS);
        }),
      ]);
    } catch {
      // The entry matters more than the follow; she can still follow from the club page.
    } finally {
      if (timer) clearTimeout(timer);
    }
  }, [visible, checked, showId]);

  return { visible, checked, setChecked, record };
}
