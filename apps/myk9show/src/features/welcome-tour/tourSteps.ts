/**
 * The six steps of the secretary welcome tour (MYK9-3590, mockup approved 2026-12-25). Each step
 * points at real elements marked `data-tour`; `tourTargets.test.ts` fails if a mark disappears.
 */
export const TOUR_TARGETS = {
  schedule: 'schedule',
  desk: 'tab-overview',
  attention: 'tab-attention',
  entries: 'tab-entries',
  finish: 'tab-results',
  reports: 'tab-reports',
  showTools: 'show-tools',
  help: 'help',
} as const;

export interface TourStep {
  title: string;
  body: string;
  /** Shorter body for a phone, where the second sentence does not fit the control. */
  phoneBody?: string;
  /** The `data-tour` marks to outline; several are outlined as one box. */
  targets: (viewportWidth: number) => readonly string[];
}

/** From here up the Show Desk has its own schedule column to point at. */
const SCHEDULE_MIN_WIDTH = 1024;

export const TOUR_STEPS: readonly TourStep[] = [
  {
    title: 'Your show at a glance',
    body: 'Show Desk has the schedule and each class. Pick a class to see who is in it, start it and print its paperwork.',
    targets: width => [width >= SCHEDULE_MIN_WIDTH ? TOUR_TARGETS.schedule : TOUR_TARGETS.desk],
  },
  {
    title: 'Never miss an important task',
    body: 'Review entries, offer waitlist spots, and see what else needs your attention.',
    targets: () => [TOUR_TARGETS.attention],
  },
  {
    title: 'Every entry in one place',
    body: 'Online and paper entries, payments and pulls live in Entry Forms. So does the Check-in desk.',
    targets: () => [TOUR_TARGETS.entries],
  },
  {
    title: 'Wrap up and paperwork',
    body: 'After judging, Finish walks you through judge sign-off, submitting results and closing the show. Reports has everything you can print.',
    targets: () => [TOUR_TARGETS.finish, TOUR_TARGETS.reports],
  },
  {
    title: 'Find anything from here',
    body: 'Show tools lists every job for this show, from adding an entry to the random draw. You can also search for a dog or a person.',
    phoneBody: 'Show tools lists every job for this show, from adding an entry to the random draw.',
    targets: () => [TOUR_TARGETS.showTools],
  },
  {
    title: 'Help is always here',
    body: 'Ask a question, open a guide, or take this tour again whenever you like.',
    targets: () => [TOUR_TARGETS.help],
  },
];
