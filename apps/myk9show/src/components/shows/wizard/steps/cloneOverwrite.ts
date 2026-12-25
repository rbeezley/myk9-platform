/**
 * What a clone would overwrite. A clone replaces the whole draft, so a form the secretary has
 * already worked on must not be replaced silently (MYK9-2958). A pristine form, or one that
 * only holds what the app filled in (the suggested name, the club she belongs to), clones
 * straight away as before.
 */
import type { WizardState } from '@/store/wizardStore';
import { DEFAULT_PREMIUM_STYLE } from '@/types/premium-types';
import { resolveBrowserTrialTimezone } from '@/features/registries';

export interface CloneOverwriteItem {
  label: string;
  /** The value she entered, shown so she can see exactly what would be lost. */
  value?: string;
}

interface DraftSlice {
  show?: Partial<WizardState['show']> | undefined;
  trials?: readonly unknown[] | undefined;
  suggestedShowName?: string | null | undefined;
  /** The logged-in secretary the step assigns on its own; hers only if she changes it. */
  autoSecretaryId?: string | null | undefined;
}

const money = (amount: unknown): string => `$${Number(amount).toFixed(2)}`;
const filled = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '';
const positive = (value: unknown): boolean => Number(value) > 0;

/** The parts of the draft she entered by hand, in the order the form shows them. */
export function listManualWork(draft: DraftSlice): CloneOverwriteItem[] {
  const { show, trials, suggestedShowName, autoSecretaryId } = draft;
  if (!show) return [];
  const items: CloneOverwriteItem[] = [];
  // A name the app suggested is not hers until she changes it.
  if (filled(show.name) && show.name !== suggestedShowName) {
    items.push({ label: 'Show name', value: show.name.trim() });
  }
  if (filled(show.location)) {
    items.push({ label: 'Location', value: show.location.split('\n')[0]?.trim() ?? '' });
  }
  if (filled(show.startDate) || filled(show.endDate)) items.push({ label: 'Show dates' });
  if (filled(show.entryOpenDate) || filled(show.entryCloseDate)) {
    items.push({ label: 'Entry dates' });
  }
  if (positive(show.preEntryFee)) {
    items.push({ label: 'Pre-entry fee', value: money(show.preEntryFee) });
  }
  if (positive(show.dayOfShowFee)) {
    items.push({ label: 'Day-of-show fee', value: money(show.dayOfShowFee) });
  }
  if (show.organization && show.organization !== 'AKC') {
    items.push({ label: 'Organization', value: show.organization });
  }
  if (show.startingArmbandNumber !== undefined && show.startingArmbandNumber !== 100) {
    items.push({ label: 'Starting armband', value: String(show.startingArmbandNumber) });
  }
  if (positive(show.juniorHandlerFee)) {
    items.push({ label: 'Junior handler fee', value: money(show.juniorHandlerFee) });
  }
  if (!show.styleInherited && show.style !== undefined && show.style !== DEFAULT_PREMIUM_STYLE) {
    items.push({ label: 'Premium style' });
  }
  if (show.timezone && show.timezone !== resolveBrowserTrialTimezone()) {
    items.push({ label: 'Time zone', value: show.timezone });
  }
  if (show.latitude != null || show.longitude != null) items.push({ label: 'Venue pin' });
  if (show.onlineEntriesEnabled === false) items.push({ label: 'Online entries turned off' });
  if (show.acceptCheckPayments || show.acceptCashPayments) {
    items.push({ label: 'Check and cash settings' });
  }
  if (show.judgeIds?.length) items.push({ label: 'Judges' });
  const officials = show.officials;
  const secretary = (officials?.secretary ?? []).filter(id => id !== autoSecretaryId);
  if (officials && [secretary, officials.chairman, officials.steward].some(r => r?.length)) {
    items.push({ label: 'Officials' });
  }
  if (trials?.length) {
    items.push({ label: trials.length === 1 ? '1 trial' : `${trials.length} trials` });
  }
  return items;
}
