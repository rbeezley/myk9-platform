/**
 * The setup fee grid's rules (MYK9-3044). A class's fee is per class, not per trial: every
 * trial's copy of a class (same element|level|section) carries the same `entryFee`, stored in
 * its wizard `customizations` and saved as `classes.entry_fee`, the field Edit class edits
 * (MYK9-1931). A blank fee follows the show's pre-entry fee, as `private.price_entry_fee` and
 * `getShowEntryFee` price it. Zero is never a price there, so the grid refuses $0 (owner
 * decision 2026-12-14: no free classes for now) instead of showing "Free entry" while the
 * show's fee is charged.
 */
import { getWizardClassIdentityKey, type WizardClassItem } from './ClassSelectionStep.helpers';

/** A class's key; a draft class saved without customizations is keyed as an empty class. */
const keyOf = (cls: WizardClassItem) =>
  getWizardClassIdentityKey({ ...cls, customizations: cls.customizations ?? {} });

export interface FeeTrial {
  id: string;
  classes: WizardClassItem[];
}

export type FeeInput =
  { kind: 'blank' } | { kind: 'set'; amount: number } | { kind: 'error'; message: string };

/** The most a class fee may be; a typo such as 2500 for 25.00 is caught beside the field. */
export const MAX_CLASS_FEE = 1000;

/** Reads what the secretary typed in a fee box. */
export function parseClassFeeInput(text: string): FeeInput {
  const raw = text.trim().replace(/^\$/, '').trim();
  if (raw === '') return { kind: 'blank' };
  // A comma is either a thousands separator (no class fee is that large) or a decimal comma
  // ("20,5"); dropping it would read $205, so it is refused instead.
  if (raw.includes(',')) {
    return { kind: 'error', message: 'Use a period for cents, like 20.50.' };
  }
  if (raw.startsWith('-')) {
    return { kind: 'error', message: "A fee can't be negative." };
  }
  if (!/^\d*\.?\d{0,2}$/.test(raw) || raw === '.') {
    return { kind: 'error', message: 'Enter an amount like 20 or 20.00.' };
  }
  const amount = Number(raw);
  if (!Number.isFinite(amount)) {
    return { kind: 'error', message: 'Enter an amount like 20 or 20.00.' };
  }
  if (amount === 0) {
    return {
      kind: 'error',
      message: "A class can't be free. Leave it blank to charge the show fee.",
    };
  }
  if (amount > MAX_CLASS_FEE) {
    return { kind: 'error', message: `That is more than $${MAX_CLASS_FEE}. Check the amount.` };
  }
  return { kind: 'set', amount: Math.round(amount * 100) / 100 };
}

/** A class's own fee, or undefined when it follows the show's fee (blank, 0 or unreadable). */
export function ownClassFee(
  customizations: Record<string, unknown> | undefined
): number | undefined {
  const value = Number(customizations?.entryFee);
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

export interface FeeRow {
  key: string;
  className: string;
  /** The one fee every trial's copy of this class charges; undefined is the show fee. */
  fee: number | undefined;
  /**
   * Set when the trials disagreed (a clone of a show that priced a class differently per
   * trial): each fee they had, undefined for "show fee". The first own fee wins everywhere,
   * grid, Review and save alike, and the grid says so beside the class.
   */
  differing?: Array<number | undefined>;
}

/** One row per class across all trials, in the order the classes first appear. */
export function collectFeeRows(trials: readonly FeeTrial[]): FeeRow[] {
  const rows = new Map<string, FeeRow & { seen: Array<number | undefined> }>();
  for (const trial of trials) {
    for (const cls of trial.classes) {
      const key = keyOf(cls);
      const fee = ownClassFee(cls.customizations);
      const row = rows.get(key) ?? {
        key,
        className: String(cls.customizations?.className ?? '') || 'Class',
        fee: undefined,
        seen: [],
      };
      if (!row.seen.includes(fee)) row.seen.push(fee);
      if (row.fee === undefined && fee !== undefined) row.fee = fee;
      rows.set(key, row);
    }
  }
  return [...rows.values()].map(({ seen, ...row }) =>
    seen.length > 1 ? { ...row, differing: seen } : row
  );
}

/** The id of a row's fee box, shared by the grid and the step's validation. */
export function classFeeFieldId(index: number): string {
  return `class-fee-${index}`;
}

/** Why a class fee is below the show's junior handler fee, which the server refuses. */
export function juniorFeeConflict(
  fee: number | undefined,
  juniorFee: number | undefined
): string | null {
  if (fee === undefined || juniorFee === undefined || juniorFee <= 0) return null;
  return fee < juniorFee
    ? `A class fee can't be less than the junior handler fee (${formatDollars(juniorFee)}).`
    : null;
}

const formatDollars = (amount: number) => `$${amount.toFixed(2)}`;

/** "Trials had different fees ($20.00, show fee). Every trial will charge $20.00." */
export function differingFeesNote(row: FeeRow): string | null {
  if (!row.differing || row.fee === undefined) return null;
  const had = row.differing.map(fee => (fee === undefined ? 'show fee' : formatDollars(fee)));
  return `The trials had different fees (${had.join(', ')}). Every trial will charge ${formatDollars(row.fee)}.`;
}

/** The fee each class key carries, for keys that have one. */
export function feeMapOf(trials: readonly FeeTrial[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const row of collectFeeRows(trials)) {
    if (row.fee !== undefined) map.set(row.key, row.fee);
  }
  return map;
}

function withFee(cls: WizardClassItem, fee: number | undefined): WizardClassItem {
  if (ownClassFee(cls.customizations) === fee) return cls;
  const customizations = { ...cls.customizations };
  if (fee === undefined) delete customizations.entryFee;
  else customizations.entryFee = fee;
  return { ...cls, customizations };
}

/**
 * Class lists after giving each class the fee `feeFor` names for its key. Only trials whose
 * classes change are returned, so the caller writes nothing for the rest.
 */
export function applyFees(
  trials: readonly FeeTrial[],
  feeFor: (key: string) => number | undefined
): Array<{ id: string; classes: WizardClassItem[] }> {
  const changed: Array<{ id: string; classes: WizardClassItem[] }> = [];
  for (const trial of trials) {
    const classes = trial.classes.map(cls => withFee(cls, feeFor(keyOf(cls))));
    if (classes.some((cls, index) => cls !== trial.classes[index])) {
      changed.push({ id: trial.id, classes });
    }
  }
  return changed;
}

/**
 * Give every class the show's fee for its class, from `fees` (feeMapOf the draft). The map is
 * the authority: a class definition rebuilt from an older selection may still carry a fee
 * that was since changed or cleared, and that stale fee is overwritten, never kept.
 */
export function withShowFees(
  classes: readonly WizardClassItem[],
  fees: ReadonlyMap<string, number>
): WizardClassItem[] {
  return classes.map(cls => withFee(cls, fees.get(keyOf(cls))));
}

/** The fee a saved class carries: its class's one fee in `fees`, never a per-trial leftover. */
export function savedClassFee(
  cls: WizardClassItem,
  fees: ReadonlyMap<string, number>
): number | undefined {
  return fees.get(keyOf(cls));
}

/** How many classes "Set every class to" would change. */
export function countSetAllChanges(rows: readonly FeeRow[], fee: number | undefined): number {
  return rows.filter(row => row.fee !== fee).length;
}

export type FeeSource = 'set here' | 'show fee';

export interface EffectiveFee {
  amount: number;
  source: FeeSource;
}

/** The pre-entry fee a class charges: its own fee when set, else the show's fee. */
export function effectiveClassFee(own: number | undefined, showFee: number): EffectiveFee {
  return own !== undefined && own > 0
    ? { amount: own, source: 'set here' }
    : { amount: Math.max(showFee, 0), source: 'show fee' };
}

export interface ReviewFeeLine {
  classNames: string[];
  amount: number;
  source: FeeSource;
}

/** Review's fee table: classes with the same fee and source share one line. */
export function reviewFeeLines(rows: readonly FeeRow[], showFee: number): ReviewFeeLine[] {
  const lines: ReviewFeeLine[] = [];
  for (const row of rows) {
    const { amount, source } = effectiveClassFee(row.fee, showFee);
    const line = lines.find(l => l.amount === amount && l.source === source);
    if (line) line.classNames.push(row.className);
    else lines.push({ classNames: [row.className], amount, source });
  }
  return lines;
}
