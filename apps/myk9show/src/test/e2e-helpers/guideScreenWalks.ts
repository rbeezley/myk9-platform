import { walkAssignJudgesScreens } from './guideAssignJudgesScreens';
import { walkClubAdminScreens, walkClubShowScreens } from './guideClubAdminScreens';
import { walkEntryFormScreens } from './guideEntryFormScreens';
import {
  walkEntryActionScreens,
  walkSignedOutScreens,
  walkWizardScreens,
} from './guideExhibitorFlowScreens';
import { walkMessageScreens } from './guideMessageScreens';
import { walkShowDeskScreens } from './guideShowDeskScreens';

/**
 * MYK9-2415: the screen walks that each run as one test of the rendered-text walk. A walk opens
 * screens of one kind, reads them and closes them, so one failing walk names itself. `role` is who
 * the record credits the screens to; `signIn` is who signs in first (nobody, for signed-out pages).
 */
export const SCREEN_WALKS = [
  {
    name: 'secretary entry form',
    role: 'secretary',
    signIn: 'secretary',
    walk: walkEntryFormScreens,
  },
  {
    name: 'secretary Show Desk class',
    role: 'secretary',
    signIn: 'secretary',
    walk: walkShowDeskScreens,
  },
  {
    name: 'secretary Assign judges',
    role: 'secretary',
    signIn: 'secretary',
    walk: walkAssignJudgesScreens,
  },
  {
    name: 'secretary Message Center',
    role: 'secretary',
    signIn: 'secretary',
    walk: walkMessageScreens,
  },
  { name: 'signed-out', role: 'exhibitor', signIn: undefined, walk: walkSignedOutScreens },
  { name: 'judge signed-out', role: 'judge', signIn: undefined, walk: walkSignedOutScreens },
  {
    name: 'exhibitor entry actions',
    role: 'exhibitor',
    signIn: 'exhibitor',
    walk: walkEntryActionScreens,
  },
  {
    name: 'exhibitor entry wizard',
    role: 'exhibitor',
    signIn: 'exhibitor',
    walk: walkWizardScreens,
  },
  {
    name: 'club admin Members',
    role: 'club-admin',
    signIn: 'club-admin',
    walk: walkClubAdminScreens,
  },
  {
    name: 'club admin show page',
    role: 'club-admin',
    signIn: 'club-admin',
    walk: walkClubShowScreens,
  },
] as const;
