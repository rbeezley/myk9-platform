import { getTrialTimezone } from '@/features/registries';
import type { Show } from '@/types/show-types';
import { calendarDateInTimeZone } from '@/utils/calendarDate';

import type { ShowMapTrialInput } from '../showMapTypes';
import { daysUntilShowStart } from './readyForShowDay';

/**
 * Router state that "See what blocks publishing" carries to Show Desk (MYK9-2775). A fresh value
 * on every click, so a second click on Show Desk itself opens the collapsed list again.
 */
export const SEE_PUBLISH_BLOCKERS_STATE = 'seePublishBlockers';

export type SeePublishBlockersState = { [SEE_PUBLISH_BLOCKERS_STATE]?: number };

export function seePublishBlockersState(): SeePublishBlockersState {
  return { [SEE_PUBLISH_BLOCKERS_STATE]: Date.now() };
}

/**
 * From the show's start date on (MYK9-2775) the list is one collapsed line, and Show Desk puts it
 * after the class work, so the class entries keep the top of the window (MYK9-1989).
 */
export function isPublishListCollapsed(show: Show, trials: ShowMapTrialInput[], now: Date) {
  if (!show.startDate) return false;
  const today = calendarDateInTimeZone(now, getTrialTimezone(trials[0]));
  const days = daysUntilShowStart(show.startDate, today);
  return days !== null && days <= 0;
}
