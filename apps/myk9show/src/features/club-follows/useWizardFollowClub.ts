import { useCallback, useState } from 'react';
import { useDirectoryViewer } from '@/hooks/useDirectoryViewer';
import { useClubFollowState, useToggleClubFollow } from './useClubFollow';

export interface WizardFollowClub {
  /** Whether the box shows: a signed-in exhibitor, a club that takes followers, not following yet. */
  visible: boolean;
  /** Pre-ticked (Richard, 2026-12-15); she can untick it. */
  checked: boolean;
  setChecked: (checked: boolean) => void;
  /** Follows the club if the box is showing and ticked. Never throws: a failed follow must not stop an entry. */
  record: () => Promise<void>;
}

/**
 * MYK9-3111: "Follow this club for new trials" on the exhibitor's payment step. Staff keying an entry
 * for someone else (`enabled` false) never follow on her behalf.
 */
export function useWizardFollowClub({
  clubId,
  enabled,
}: {
  clubId: string | undefined;
  enabled: boolean;
}): WizardFollowClub {
  const { isSignedIn } = useDirectoryViewer();
  const active = enabled && isSignedIn && Boolean(clubId);
  const { data } = useClubFollowState(clubId ?? '', active);
  const toggle = useToggleClubFollow(clubId ?? '');
  const [checked, setChecked] = useState(true);
  const visible = active && data?.enabled === true && data.following === false;
  const { mutateAsync } = toggle;

  const record = useCallback(async () => {
    if (!visible || !checked) return;
    try {
      await mutateAsync(true);
    } catch {
      // The entry matters more than the follow; she can still follow from the club page.
    }
  }, [visible, checked, mutateAsync]);

  return { visible, checked, setChecked, record };
}
