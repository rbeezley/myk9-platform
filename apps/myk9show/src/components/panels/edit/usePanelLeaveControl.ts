import { useEffect, type MutableRefObject } from 'react';

/** What a host asks of the panel before it takes the person somewhere else (MYK9-3680). */
export interface PanelLeaveControl {
  /** True when closing now would lose something typed. */
  unsaved: boolean;
  /** Runs `leave` as the panel's own navigation, saving nothing. */
  leaveNow: (leave: () => void) => void;
  /** Saves as Save Changes does, then runs `leave` only if every part saved. */
  saveThen: (leave: () => void) => void;
}

export function usePanelLeaveControl(
  ref: MutableRefObject<PanelLeaveControl | null> | undefined,
  control: PanelLeaveControl
) {
  useEffect(() => {
    if (!ref) return;
    ref.current = control;
    return () => {
      ref.current = null;
    };
  });
}
