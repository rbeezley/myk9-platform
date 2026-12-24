import {
  buildExhibitorRegistrationPath,
  buildSecretaryRegistrationPath,
  buildShowDeskLateEntryPath,
} from '@/pages/RegistrationWizardPage.routes';
import { getAddClassesHref } from '@/pages/secretary/ShowCreationWizard/addClassesHref';
import { getAddTrialsHref } from '@/pages/secretary/ShowCreationWizard/addTrialsHref';
import { getCheckInDeskHref } from '@/components/entries/management/checkInDesk/checkInDeskRoutes';
import {
  getEntryListHref,
  getJudgeLimitsHref,
} from '@/components/entries/management/entryManagementViews';
import { getEntryManagementHref } from '@/features/entry-operations/entryAttentionRoutes';
import {
  getClosedShowEntryBlock,
  isShowClosedForEntries,
} from '@/features/show-map/closedShowEntryBlock';
import { getShowHomeHref } from '@/features/show-map/cockpit/cockpitRoutes';
import { TRIAL_SECRETARY_ONLY_REASON } from './trialSecretaryAccess';
import { buildSelectClassesAction } from './selectClassesAction';
import type { AppAction } from './actionRegistry';
import { REPORT_SEARCH_ALIASES } from '@/lib/reports/reportSearchAliases';
import {
  editTab,
  reportHref,
  SETUP_AND_REPORT_EXTRA_ROWS,
  type CatalogueWhere,
  type RowSpec,
} from './showToolsCatalogueRows';
import { SHOW_DESK_TOOL_PARAM, type ShowToolItem } from './showToolActions';

/**
 * THE show catalogue (MYK9-3055, step 2 of MYK9-3053): one fixed list of what a secretary can do
 * with a show, resolved from the show id alone. Every show tab (Show Desk, Entry Forms, Finish,
 * Reports, Details) offers these rows in these positions; a page only adds a row's live badge or
 * a reason it is unavailable here (`ShowToolItem` registrations, matched by tool id).
 *
 * Groups run in the order a secretary reaches for them; Close the show is its own block.
 */
export const SHOW_CATALOGUE_GROUPS = [
  { id: 'tools-entries', label: 'Entries and payments' },
  { id: 'tools-show-day', label: 'Show day' },
  { id: 'tools-messages', label: 'Messages' },
  { id: 'tools-setup', label: 'Show setup' },
  { id: 'tools-reports', label: 'Printing and reports' },
  { id: 'tools-logistics', label: 'Logistics' },
  { id: 'tools-close', label: 'End of show' },
] as const;

export type ShowCatalogueGroupId = (typeof SHOW_CATALOGUE_GROUPS)[number]['id'];

/** The block drawn apart from the routine groups. */
export const CLOSE_SHOW_GROUP_ID = 'tools-close' satisfies ShowCatalogueGroupId;

export interface ShowCatalogueViewer {
  /** Holds the operational (trial secretary or site admin) role over this show. */
  canOperateShow: boolean;
  showStatus?: string | undefined;
  showStarted?: boolean | undefined;
  /** Show Desk tool ids a "This show uses..." switch has turned off. */
  hiddenToolIds?: ReadonlySet<string> | undefined;
  /** Set for a random-draw show (MYK9-3423): it gets the Random draw row. */
  draw?: { run: boolean } | undefined;
  /** What the page on screen registered: its badges and reasons, by tool id. */
  showTools?: readonly ShowToolItem[] | undefined;
}

// On Show Desk itself the link is search-only, so its day, filter and focus survive the panel
// opening (the merge in `useCurrentActions`); from any other tab it goes to Show Desk.
const deskTool = (id: string) => (showId: string, where: CatalogueWhere) => {
  const query = `?${SHOW_DESK_TOOL_PARAM}=${encodeURIComponent(id)}`;
  return where.showHome ? query : getShowHomeHref({ showId, state: {} }) + query;
};
const messagesHref = (showId: string) => `/secretary/messages?showId=${encodeURIComponent(showId)}`;

const RANDOM_DRAW_ROW_ID = 'random-draw';

const ROWS: readonly RowSpec[] = [
  {
    id: 'entry-forms',
    group: 'tools-entries',
    label: 'Entry forms',
    description: 'Every form, with filters',
    aliases: [
      'entries',
      'all entries',
      'forms',
      'registrations',
      'filter',
      'change handler',
      'confirmation',
      'resend confirmation',
    ],
    icon: 'entry-forms',
    href: showId => getEntryManagementHref({ showId }),
  },
  {
    id: 'unpaid-entries',
    group: 'tools-entries',
    label: 'Unpaid entries',
    description: 'Entries with a balance due',
    aliases: [
      'owe',
      'owes',
      'owed',
      'money',
      'balance',
      'payment due',
      'payments',
      'unpaid',
      'record payment',
      'check payment',
      'cash payment',
      'mark paid',
      'take payment',
      'enter payment',
      'unpaid fees',
    ],
    icon: 'payments',
    href: showId => getEntryManagementHref({ showId, payment: 'pending' }),
  },
  {
    // MYK9-3423: the draw card sits on the Waitlist tab; this is a way in, not a second screen.
    id: RANDOM_DRAW_ROW_ID,
    group: 'tools-entries',
    label: 'Random draw',
    description: 'Check the draw entries and run the draw',
    aliases: ['draw', 'run the draw', 'drawing', 'lottery'],
    icon: 'entry-forms',
    href: showId => getEntryListHref(showId, 'waitlist'),
  },
  {
    id: 'entry-list-waitlist',
    group: 'tools-entries',
    label: 'Waitlist',
    description: 'Offer open spots',
    aliases: ['promote', 'offer a spot', 'limit', 'daily limit'],
    icon: 'entry-forms',
    href: showId => getEntryListHref(showId, 'waitlist'),
  },
  {
    id: 'entry-list-move-ups',
    group: 'tools-entries',
    label: 'Class changes',
    description: 'Move-up requests to review',
    aliases: ['move-up', 'move up', 'move-ups', 'move up requests', 'level change'],
    icon: 'entry-forms',
    href: showId => getEntryListHref(showId, 'move-ups'),
  },
  {
    id: 'entry-list-pulls',
    group: 'tools-entries',
    label: 'Pulls',
    description: 'Dogs pulled from classes, and their refunds',
    aliases: ['pulled', 'withdraw', 'scratch', 'refund'],
    icon: 'entry-forms',
    href: showId => getEntryListHref(showId, 'pulls'),
  },
  {
    id: 'entry-list-registration-needed',
    group: 'tools-entries',
    label: 'Registration number needed',
    aliases: ['registration number', 'missing registration', 'held entries'],
    icon: 'entry-forms',
    href: showId => getEntryListHref(showId, 'registration-needed'),
  },
  {
    id: 'check-in-desk',
    group: 'tools-show-day',
    label: 'Check-in desk',
    description: 'Look up exhibitors by name, dog or armband and check them in',
    aliases: ['check in', 'check-in', 'arrivals'],
    icon: 'check-in',
    href: showId => getCheckInDeskHref({ showId }),
  },
  {
    id: 'self-checkin',
    group: 'tools-show-day',
    label: 'Self check-in',
    aliases: ['self check in', 'qr', 'qr code', 'scan'],
    icon: 'self-check-in',
    href: deskTool('self-checkin'),
  },
  {
    id: 'access-codes',
    group: 'tools-show-day',
    label: 'Access codes',
    description: 'Judge and ringside entry codes',
    aliases: ['judge code', 'ringside code', 'scoring code', 'passcode', 'passcodes'],
    icon: 'access-codes',
    href: deskTool('access-codes'),
  },
  {
    // Show Desk owns the Post control; Finish gets no second one (MYK9-2877).
    id: 'post-results',
    group: 'tools-show-day',
    label: 'Post results',
    description: 'Open Show Desk to post and print a class',
    aliases: ['release', 'release results', 'publish results', 'post and print results', 'print'],
    icon: 'send',
    href: showId => getShowHomeHref({ showId, state: {} }),
    secretaryOnly: true,
  },
  {
    id: 'message-exhibitors',
    group: 'tools-messages',
    label: 'Send a message',
    description: "Send a message or email to this show's exhibitors",
    aliases: [
      'message exhibitors',
      'email everyone',
      'email all',
      'email exhibitors',
      'announcement',
      'compose',
      'send',
    ],
    icon: 'message',
    href: showId => `${messagesHref(showId)}&compose=1`,
  },
  {
    id: 'sent-messages',
    group: 'tools-messages',
    label: 'Messages',
    description: "Read this show's messages and replies",
    aliases: ['sent messages', 'sent', 'history', 'communication history', 'replies'],
    icon: 'message',
    href: messagesHref,
  },
  {
    id: 'email-delivery',
    group: 'tools-messages',
    label: 'Email delivery status',
    description: "See which of this show's emails arrived and which need attention",
    aliases: ['email delivery', 'bounced', 'did my email arrive', 'delivery status'],
    icon: 'email-delivery',
    href: showId => `${messagesHref(showId)}&view=email`,
  },
  {
    id: 'judges',
    group: 'tools-setup',
    label: 'Judges',
    description: 'Assign judges to trials',
    aliases: ['judge roster', 'assign judge', 'change judge', 'officials'],
    icon: 'members',
    href: editTab('judges'),
  },
  {
    id: 'entry-fees',
    group: 'tools-setup',
    label: 'Entry fees',
    description: 'Show fees, and which classes charge their own',
    aliases: ['fee', 'fees', 'price', 'class fee', 'cost', 'pre-entry fee'],
    icon: 'payments',
    href: editTab('fees'),
  },
  {
    id: 'entry-limits',
    group: 'tools-setup',
    label: 'Entry limits (judge limits)',
    description: 'Daily limit per judge, and the waitlist that follows',
    aliases: ['limit', 'limits', 'cap', 'daily', 'judge limit', 'daily limit', 'max entries'],
    icon: 'entry-forms',
    href: getJudgeLimitsHref,
  },
  ...SETUP_AND_REPORT_EXTRA_ROWS,
  {
    id: 'run-order',
    group: 'tools-reports',
    label: 'Run order (check-in sheet)',
    description: 'Run or armband order',
    aliases: REPORT_SEARCH_ALIASES['check-in-sheet'],
    icon: 'reports',
    href: reportHref('check-in-sheet'),
  },
  {
    id: 'score-sheets',
    group: 'tools-reports',
    label: 'Score sheets',
    aliases: REPORT_SEARCH_ALIASES.scoresheet,
    icon: 'reports',
    href: reportHref('scoresheet'),
  },
  {
    id: 'results-sheet',
    group: 'tools-reports',
    label: 'Results sheet',
    aliases: REPORT_SEARCH_ALIASES['results-sheet'],
    icon: 'reports',
    href: reportHref('results-sheet'),
  },
  {
    id: 'armband-labels',
    group: 'tools-reports',
    label: 'Armband labels',
    aliases: REPORT_SEARCH_ALIASES['armband-labels'],
    icon: 'reports',
    href: reportHref('armband-labels'),
  },
  {
    id: 'financial-report',
    group: 'tools-reports',
    label: 'Financial report',
    description: 'Totals and outstanding',
    aliases: REPORT_SEARCH_ALIASES['financial-report'],
    icon: 'reports',
    href: reportHref('financial-report'),
  },
  {
    id: 'volunteers',
    group: 'tools-logistics',
    label: 'Volunteers',
    aliases: ['helpers', 'stewards', 'workers'],
    icon: 'volunteers',
    // Its only content is a link, so the row goes straight there (MYK9-1262).
    href: showId => `/secretary/volunteers?showId=${encodeURIComponent(showId)}`,
    secretaryOnly: true,
  },
  {
    id: 'lunch-orders',
    group: 'tools-logistics',
    label: 'Lunch orders',
    aliases: ['food', 'meals'],
    icon: 'lunch',
    href: deskTool('lunch-orders'),
  },
  {
    id: 'judge-supplies',
    group: 'tools-logistics',
    label: 'Judge supplies',
    aliases: ['supplies', 'hides', 'odor'],
    icon: 'tool',
    href: deskTool('judge-supplies'),
  },
  {
    id: 'tasks-notes',
    group: 'tools-logistics',
    label: 'Tasks and notes',
    aliases: ['to do', 'todo', 'reminders'],
    icon: 'notes',
    href: deskTool('tasks-notes'),
  },
  {
    id: 'incident-log',
    group: 'tools-logistics',
    label: 'Incident log',
    aliases: ['incident', 'complaint', 'injury', 'report an incident'],
    icon: 'incident',
    href: deskTool('incident-log'),
  },
];

/** The static rows' ids, in catalogue order: what every show tab must offer. */
export const SHOW_CATALOGUE_ROW_IDS: readonly string[] = ROWS.map(row => row.id).filter(
  id => id !== RANDOM_DRAW_ROW_ID
);

/**
 * The show's rows, in menu order, for a viewer who manages it. Rows that belong to the show but
 * cannot be used by this viewer come back with a `disabledReason`; a row a "This show uses..."
 * switch turned off is absent. The page's own registration contributes a badge, a tone, and a
 * reason of its own (Add late entry with no open class) but never adds or moves a row.
 */
export function buildShowToolsCatalogue(
  showId: string,
  { showHome, shellMounted }: { showHome: boolean; shellMounted: boolean },
  viewer: ShowCatalogueViewer
): AppAction[] {
  const pageTools = new Map((viewer.showTools ?? []).map(tool => [tool.id, tool]));
  const secretaryReason = viewer.canOperateShow ? undefined : TRIAL_SECRETARY_ONLY_REASON;
  const rows = ROWS.filter(
    row => !viewer.hiddenToolIds?.has(row.id) && (row.id !== RANDOM_DRAW_ROW_ID || viewer.draw)
  ).map((row): AppAction => {
    const page = pageTools.get(row.id);
    const roleReason = row.secretaryOnly ? secretaryReason : undefined;
    const disabledReason = roleReason ?? page?.disabledReason;
    return {
      id: `show-tool-${row.id}`,
      label: row.label,
      href: row.href(showId, { showHome, shellMounted }),
      group: row.group,
      icon: row.icon,
      ...(row.description ? { description: row.description } : {}),
      ...(row.id === RANDOM_DRAW_ROW_ID && viewer.draw?.run
        ? { description: 'View draw results and waitlist order' }
        : {}),
      ...(row.aliases ? { aliases: row.aliases } : {}),
      ...(page?.attentionLabel ? { badge: page.attentionLabel } : {}),
      ...(page?.attentionLabel && page.attentionTone ? { badgeTone: page.attentionTone } : {}),
      ...(disabledReason ? { disabledReason } : {}),
      ...(roleReason ? { roleLocked: true as const } : {}),
    };
  });

  // The rows that already existed as show actions keep their ids, gates and wording.
  const addEntryReason = viewer.canOperateShow
    ? getClosedShowEntryBlock(isShowClosedForEntries(viewer.showStatus), 'add')
    : TRIAL_SECRETARY_ONLY_REASON;
  const lateEntryReason =
    secretaryReason ??
    getClosedShowEntryBlock(isShowClosedForEntries(viewer.showStatus), 'add') ??
    pageTools.get('late-entry')?.disabledReason;
  const addEntry: AppAction[] = [
    {
      id: 'show-add-mail-in-entry',
      label: 'Add entry',
      description: 'Mail-in, phone or walk-up, new dogs too',
      // The reasons the label leaves out stay findable (MYK9-672, MYK9-3055).
      aliases: ['mail-in', 'mailed', 'paper', 'phone', 'walk-up', 'walk-in', 'on behalf'],
      href: buildSecretaryRegistrationPath(showId),
      group: 'tools-entries',
      icon: 'add-entry',
      ...(addEntryReason ? { disabledReason: addEntryReason } : {}),
      ...(secretaryReason ? { roleLocked: true as const } : {}),
    },
    // A manager who is not the trial secretary cannot reach the secretary flow, so the exhibitor
    // path stays for them.
    ...(viewer.canOperateShow
      ? []
      : [
          {
            id: 'show-enter-own-dogs',
            label: 'Add entry for my dog',
            href: buildExhibitorRegistrationPath(showId),
            group: 'tools-entries' as const,
            icon: 'add-entry' as const,
          },
        ]),
    {
      // A mode of the secretary flow, not a second way to add an entry (MYK9-954).
      id: 'show-tool-late-entry',
      label: 'Add late entry',
      description: 'After entries have closed',
      aliases: ['late', 'late add'],
      href: buildShowDeskLateEntryPath(showId),
      group: 'tools-entries',
      icon: 'add-entry',
      ...(lateEntryReason ? { disabledReason: lateEntryReason } : {}),
      ...(secretaryReason ? { roleLocked: true as const } : {}),
    },
  ];

  const setup: AppAction[] = [
    {
      // The show's one edit entry point (MYK9-736, MYK9-928). SEARCH-ONLY where the shell is
      // mounted, so the panel opens over the tab she is on; on a sibling route no shell is
      // mounted, so the item goes to the show page, where the panel lives.
      id: 'show-settings',
      label: 'Edit show details',
      description: 'Dates, venue, policies, and premium',
      aliases: [
        'show details',
        'edit show',
        'settings',
        'change show',
        'closing date',
        'entry close date',
      ],
      href: shellMounted ? '?edit=true' : `/shows/${encodeURIComponent(showId)}?edit=true`,
      group: 'tools-setup',
      icon: 'edit',
    },
    {
      id: 'show-add-new-trial',
      label: 'Add trial',
      href: getAddTrialsHref(showId),
      group: 'tools-setup',
      icon: 'add-trial',
    },
    {
      id: 'show-add-classes',
      label: 'Add classes',
      href: getAddClassesHref(showId),
      group: 'tools-setup',
      icon: 'add-classes',
    },
    { ...buildSelectClassesAction(showId, showHome), group: 'tools-setup' },
  ];

  const closed = new Set(['completed', 'cancelled']).has(viewer.showStatus ?? '');
  const close: AppAction[] =
    closed || viewer.showStarted === false
      ? []
      : [
          {
            // The Results section's own close-out step, opened on it; the step's confirm dialog
            // does the work and keeps its eligibility checks.
            id: 'show-close-out',
            label: 'Close the show',
            href: `/shows/${encodeURIComponent(showId)}/results?step=close`,
            group: CLOSE_SHOW_GROUP_ID,
            icon: 'close-out',
          },
        ];

  // Stable sort: the groups in catalogue order, each keeping the order written above.
  const position = (action: AppAction) =>
    SHOW_CATALOGUE_GROUPS.findIndex(group => group.id === action.group);
  return [...addEntry, ...setup, ...rows, ...close].sort((a, b) => position(a) - position(b));
}
