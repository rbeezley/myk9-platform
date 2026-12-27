import {
  getShowEditHref,
  type ShowEditFocus,
  type ShowEditTab,
} from '@/components/shows/showEditRoutes';
import { getAddTrialsHref } from '@/pages/secretary/ShowCreationWizard/addTrialsHref';
import { formatDateRange } from '@/utils/date-format';
import { pluralize } from '@/utils/pluralize';
import type { Show } from '@/types/show-types';

import { SETUP_SHORTCUT_NAMES } from './setupShortcutNames';

export interface SetupFacts {
  show: Show;
  trialCount: number;
  classCount: number;
  /** `undefined` while the judges are not read yet: never reported as "none". */
  judgeCount: number | undefined;
  /** `undefined` while the officials are not read (offline, or still loading). */
  officials: { hasSecretary: boolean; hasChair: boolean } | undefined;
}

export interface SetupShortcut {
  id: keyof typeof SETUP_SHORTCUT_NAMES;
  name: string;
  value: string;
  action: string;
  /** A search-only string opens the Edit panel over the page; a path leaves it. */
  to: string;
}

const panel = (showId: string, tab: ShowEditTab, focus?: ShowEditFocus) => {
  const href = getShowEditHref(showId, tab, focus);
  return href.slice(href.indexOf('?'));
};

function officialsValue(officials: SetupFacts['officials']): string {
  if (!officials) return 'Trial secretary and chair';
  const { hasSecretary, hasChair } = officials;
  if (hasSecretary && hasChair) return 'Secretary and chair set';
  if (hasSecretary) return 'Secretary set, no chair';
  if (hasChair) return 'Chair set, no secretary';
  return 'No secretary or chair yet';
}

function judgesValue(count: number | undefined): string {
  if (count === undefined) return 'Add or assign judges';
  return count === 0 ? 'None added yet' : `${count} ${pluralize(count, 'judge', 'judges')}`;
}

/** The setup jobs with their current values, in the order the card shows them. */
export function buildSetupShortcuts(facts: SetupFacts): SetupShortcut[] {
  const { show, trialCount, classCount } = facts;
  const limit = show.maxTotalEntries;
  const fee = Number.parseFloat(show.preEntryFee);
  const item = (
    id: SetupShortcut['id'],
    value: string,
    action: string,
    to: string
  ): SetupShortcut => ({ id, name: SETUP_SHORTCUT_NAMES[id], value, action, to });

  return [
    item('judges', judgesValue(facts.judgeCount), 'Add a judge', panel(show.id, 'judges')),
    item('officials', officialsValue(facts.officials), 'Change', panel(show.id, 'personnel')),
    item(
      'trials',
      `${trialCount} ${pluralize(trialCount, 'trial', 'trials')}, ${classCount} ${pluralize(classCount, 'class', 'classes')}`,
      'Add a trial',
      getAddTrialsHref(show.id)
    ),
    item(
      'entryDates',
      show.entryOpenDate && show.entryCloseDate
        ? formatDateRange(show.entryOpenDate, show.entryCloseDate)
        : 'Not set',
      'Change',
      panel(show.id, 'basic', 'entry-dates')
    ),
    item(
      'fees',
      Number.isFinite(fee) && fee > 0 ? `$${fee.toFixed(2)} pre-entry` : 'Not set',
      'Change',
      panel(show.id, 'fees')
    ),
    item(
      'entryLimit',
      limit ? `${limit} ${pluralize(limit, 'entry', 'entries')}` : 'No limit set',
      limit ? 'Change' : 'Set limit',
      panel(show.id, 'fees', 'show-entry-limit')
    ),
    item(
      'premium',
      show.publishesOwnPremium ? 'You publish your own' : 'myK9Show builds it',
      show.publishesOwnPremium ? 'Change' : 'Use our own',
      panel(show.id, 'venue', 'own-premium')
    ),
    item(
      'venue',
      show.venueName || show.location || 'No venue yet',
      'Change',
      panel(show.id, 'venue', 'venue-map')
    ),
  ];
}
