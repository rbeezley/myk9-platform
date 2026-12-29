import { EXHIBITOR_PAGES } from './guideExhibitorPages';
import { CLUB_ADMIN_SCREEN_NAMES, CLUB_SHOW_SCREEN_NAMES } from './guideClubAdminScreens';
import { ENTRY_FORM_SCREEN_NAMES } from './guideEntryFormScreens';
import {
  ENTRY_ACTION_SCREEN_NAMES,
  SIGNED_OUT_SCREEN_NAMES,
  WIZARD_SCREEN_NAMES,
} from './guideExhibitorFlowScreens';
import { MESSAGE_SCREEN_NAMES } from './guideMessageScreens';
import { SHOW_DESK_SCREEN_NAMES } from './guideShowDeskScreens';
import { JUDGE_CHECK_IN_SCREEN } from './guideJudgeCheckIn';
import { JUDGE_RESULTS, JUDGE_SCREENS } from './guideJudgePages';
import { ASSIGN_JUDGES_SCREEN_NAMES } from './guideAssignJudgesScreens';
import { PALETTE_TASKS } from './guidePaletteTasks';
import { CLOSEOUT_SCREEN_NAMES, WAITLIST_SCREEN_NAMES } from './guideWaitlistScreenNames';

/**
 * MYK9-2415: every screen docs/user-guides/rendered-text.json must hold. The walk's last test
 * refuses to write the record unless all of them were captured, and a unit test holds this list
 * equal to the committed record, so a screen can be neither dropped nor added without this file
 * (and so a reviewer) seeing it.
 */
export interface ExpectedScreen {
  role: string;
  screen: string;
}

const secretary = (screen: string): ExpectedScreen => ({ role: 'secretary', screen });
const clubAdmin = (screen: string): ExpectedScreen => ({ role: 'club-admin', screen });

export const EXPECTED_SCREENS: readonly ExpectedScreen[] = [
  secretary('secretary-home'),
  secretary('show-page'),
  ...['Details', 'Entry Forms', 'Finish', 'Needs Attention', 'Reports', 'Show Desk'].map(tab =>
    secretary(`show-tab: ${tab}`)
  ),
  ...['entries', 'reports', 'results', 'register'].map(page => secretary(`show-page: ${page}`)),
  ...['Show Catalog', 'Financial Report'].flatMap(name => [
    secretary(`report: ${name}`),
    secretary(`report page: ${name}`),
  ]),
  secretary('report page: Armband Labels'),
  secretary('report picker: More reports'),
  ...['one class', 'dog menu', 'check-in picker'].map(part => secretary(`show desk: ${part}`)),
  ...[
    'Basic Info',
    'Officials',
    'Judges',
    'Fees',
    'Entry limits',
    'Venue, rules & features',
    'Waitlist & draw',
  ].map(tab => secretary(`edit show: ${tab}`)),
  secretary('palette'),
  ...PALETTE_TASKS.map(t => secretary(`palette: ${t.task}`)),
  secretary('palette: Email delivery, Scheduled email settings'),
  ...ENTRY_FORM_SCREEN_NAMES.map(secretary),
  ...SHOW_DESK_SCREEN_NAMES.map(secretary),
  ...MESSAGE_SCREEN_NAMES.map(secretary),
  ...ASSIGN_JUDGES_SCREEN_NAMES.map(secretary),
  ...CLOSEOUT_SCREEN_NAMES.map(secretary),
  ...WAITLIST_SCREEN_NAMES.map(screen => ({ role: 'exhibitor', screen })),
  ...EXHIBITOR_PAGES.map(p => ({ role: 'exhibitor', screen: `exhibitor: ${p.path}` })),
  { role: 'exhibitor', screen: 'exhibitor: dog page Actions' },
  { role: 'exhibitor', screen: 'exhibitor: show register' },
  ...[...SIGNED_OUT_SCREEN_NAMES, ...WIZARD_SCREEN_NAMES, ...ENTRY_ACTION_SCREEN_NAMES].map(
    screen => ({
      role: 'exhibitor',
      screen,
    })
  ),
  ...['Shows', 'Members', 'Payments', 'About'].map(tab => clubAdmin(`club page tab: ${tab}`)),
  clubAdmin('club palette'),
  ...['Basic Info', 'Contact', 'Premium'].map(tab => clubAdmin(`club palette: Edit club, ${tab}`)),
  clubAdmin('club palette: Add show for this club'),
  ...CLUB_ADMIN_SCREEN_NAMES.map(clubAdmin),
  ...CLUB_SHOW_SCREEN_NAMES.map(clubAdmin),
  ...JUDGE_SCREENS.filter(s => s.screen !== 'judge: scoresheet').map(s => ({
    role: 'judge',
    screen: s.screen,
  })),
  { role: 'judge', screen: JUDGE_CHECK_IN_SCREEN },
  ...SIGNED_OUT_SCREEN_NAMES.map(screen => ({ role: 'judge', screen })),
  { role: 'judge', screen: 'judge: scoresheet' },
  ...JUDGE_RESULTS.map(result => ({ role: 'judge', screen: `judge: scoresheet, ${result}` })),
  { role: 'judge', screen: 'judge: scoresheet, Qualified, before Save' },
  { role: 'judge', screen: 'judge: Score Confirmation' },
];
