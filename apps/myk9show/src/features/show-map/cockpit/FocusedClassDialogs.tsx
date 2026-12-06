import { SetupClassDialogs } from '@/components/shows/tabs/SetupClassDialogs';
import type { ComponentProps } from 'react';

import { FocusedClassSettings } from './FocusedClassSettings';
import { useClassShowDayDraft, type ClassShowDaySettings } from './useClassShowDayDraft';

/** What the cockpit hands Edit class about the focused class (MYK9-2379). */
export interface FocusedClassShowDay extends ClassShowDaySettings {
  /** False once the live judge control would be locked: Edit class's own Judge field takes over. */
  showJudge: boolean;
}

type DialogProps = Omit<ComponentProps<typeof SetupClassDialogs>, 'liveSettings' | 'showDay'>;

/**
 * Edit class opened from Show Desk. Holds the Show day section's draft beside the dialog, so
 * Save Changes writes it with the class details (MYK9-2805) and Cancel drops it with them. The
 * host is one component whether or not the class settings are ready, so a dialog already open
 * keeps its edits when they come and go.
 */
export function FocusedClassDialogs({
  showDay,
  ...dialog
}: DialogProps & { showDay: FocusedClassShowDay | undefined }) {
  const draft = useClassShowDayDraft(dialog.showId, showDay);
  return (
    <>
      <SetupClassDialogs
        {...dialog}
        liveSettings={
          showDay ? (
            <FocusedClassSettings
              showId={dialog.showId}
              focused={showDay.focused}
              sourceClass={showDay.sourceClass}
              timeZone={showDay.timeZone}
              judges={showDay.judges}
              showJudge={showDay.showJudge}
              draft={draft}
            />
          ) : undefined
        }
        showDay={
          showDay ? { dirty: draft.dirty, confirm: draft.confirm, save: draft.save } : undefined
        }
      />
      {draft.statusDialog}
    </>
  );
}
