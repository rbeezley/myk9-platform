/**
 * Deep links into the show Edit panel.
 *
 * The panel is opened by local state in `ShowManagementShell`, not by a route, so the
 * only way another page can reach it is the query-param convention that already exists
 * for `?edit=true`: the shell reads the param on mount, opens the panel, then strips it
 * so a refresh or a shared URL does not reopen the editor.
 *
 * `editTab` extends that to say WHICH tab. It exists for F4/F12: the show's judge roster
 * is owned by the Judges tab, and every surface that assigns a judge to a class — the
 * creation wizard, Setup → Classes, the class Edit panel, Add Classes — could only offer
 * a list it had no way to extend. Rather than reimplement judge management in four
 * places (which this phase of the project explicitly tries to stop), each links here.
 */

/** What the show's edit panel is called wherever the app names it (MYK9-3656). */
export const SHOW_EDIT_LABEL = 'Edit show';

/** Query param naming the tab the Edit panel should open on. */
export const SHOW_EDIT_TAB_PARAM = 'editTab';

/** Tabs the Edit panel can be deep-linked to. Must match the ids in `SHOW_EDIT_SECTIONS`. */
export const SHOW_EDIT_TABS = [
  'basic',
  'trials',
  'personnel',
  'judges',
  'fees',
  'limits',
  'venue',
  'waitlist',
  'premium',
] as const;

export type ShowEditTab = (typeof SHOW_EDIT_TABS)[number];

export const DEFAULT_SHOW_EDIT_TAB: ShowEditTab = 'basic';

/**
 * Read the requested tab, ignoring anything unrecognised.
 *
 * An unknown value falls back to the default rather than being passed through: it comes from a
 * URL anyone can edit, and there is no section to scroll to for it.
 */
export function normalizeShowEditTab(raw: string | null | undefined): ShowEditTab {
  return (SHOW_EDIT_TABS as readonly string[]).includes(raw ?? '')
    ? (raw as ShowEditTab)
    : DEFAULT_SHOW_EDIT_TAB;
}

/**
 * Query param naming the one control the Edit panel should scroll to once it opens (MYK9-2836,
 * MYK9-2837). Like `editTab` it is a one-shot instruction the shell reads and strips.
 */
export const SHOW_EDIT_FOCUS_PARAM = 'editFocus';

/** Controls the Edit panel can be deep-linked to, each mapped to the element id it lives on. */
export const SHOW_EDIT_FOCUS_TARGETS = {
  /** Basic Info: the Entry Period control (when entries open and close). */
  'entry-dates': 'show-entry-period',
  /** Premium: the "We publish our own premium list" switch. */
  'own-premium': 'show-uses-row-publishesOwnPremium',
  /** Venue, rules & features: the Day-of entries card heading (MYK9-3150). */
  'day-of-entries': 'day-of-entries-heading',
  /** Entry limits: the show-wide entry limit field (MYK9-3654). */
  'show-entry-limit': 'maxTotalEntries',
  /** Entry limits: the judges' daily limits (MYK9-3700). */
  'judge-limits': 'judge-day-limits',
} as const;

export type ShowEditFocus = keyof typeof SHOW_EDIT_FOCUS_TARGETS;

/** Read the requested focus target, ignoring anything unrecognised (the value comes from a URL). */
export function normalizeShowEditFocus(raw: string | null | undefined): ShowEditFocus | null {
  return raw && Object.prototype.hasOwnProperty.call(SHOW_EDIT_FOCUS_TARGETS, raw)
    ? (raw as ShowEditFocus)
    : null;
}

/** Open the show's Edit panel on a given tab, optionally scrolled to one control. */
export function getShowEditHref(
  showId: string,
  tab: ShowEditTab = DEFAULT_SHOW_EDIT_TAB,
  focus?: ShowEditFocus
): string {
  const params = new URLSearchParams({ edit: 'true' });
  if (tab !== DEFAULT_SHOW_EDIT_TAB) params.set(SHOW_EDIT_TAB_PARAM, tab);
  if (focus) params.set(SHOW_EDIT_FOCUS_PARAM, focus);
  return `/shows/${showId}?${params.toString()}`;
}

/** Query param naming the trial whose Edit Trial panel the shell should open (MYK9-3585). */
export const SHOW_EDIT_TRIAL_PARAM = 'editTrial';

/**
 * Open one trial's Edit Trial panel over Needs Attention, so closing it returns to the list.
 * A one-shot instruction, read and stripped by `ShowManagementShell`.
 */
export function getShowEditTrialHref(showId: string, trialId: string): string {
  const params = new URLSearchParams({ [SHOW_EDIT_TRIAL_PARAM]: trialId });
  return `/shows/${showId}/attention?${params.toString()}`;
}

/** Show settings at when entries open and close. */
export function getShowEntryDatesHref(showId: string): string {
  return getShowEditHref(showId, 'basic', 'entry-dates');
}

/** Show settings at the "We publish our own premium list" switch. */
export function getShowOwnPremiumHref(showId: string): string {
  return getShowEditHref(showId, 'premium', 'own-premium');
}

/** Show settings at the Day-of entries card. */
export function getShowDayOfEntriesHref(showId: string): string {
  return getShowEditHref(showId, 'venue', 'day-of-entries');
}

/** The one place that owns which judges a show has. */
export function getShowJudgesHref(showId: string): string {
  return getShowEditHref(showId, 'judges');
}

/** The one place that owns how entries are accepted (first received or random draw) and the waitlist (MYK9-3185). */
export function getShowWaitlistSettingsHref(showId: string): string {
  return getShowEditHref(showId, 'waitlist');
}
