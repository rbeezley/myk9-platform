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
  const raw = text.trim().replace(/^\$/, '').replace(/,/g, '').trim();
  if (raw === '') return { kind: 'blank' };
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
  fee: number | undefined;
}

/** One row per class across all trials, in the order the classes first appear. */
export function collectFeeRows(trials: readonly FeeTrial[]): FeeRow[] {
  const rows = new Map<string, FeeRow>();
  for (const trial of trials) {
    for (const cls of trial.classes) {
      const key = keyOf(cls);
      const existing = rows.get(key);
      const fee = ownClassFee(cls.customizations);
      if (!existing) {
        rows.set(key, {
          key,
          className: String(cls.customizations?.className ?? '') || 'Class',
          fee,
        });
      } else if (existing.fee === undefined && fee !== undefined) {
        existing.fee = fee;
      }
    }
  }
  return [...rows.values()];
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

/** Give newly picked classes the fee their class already has in another trial. */
export function withKnownFees(
  classes: readonly WizardClassItem[],
  fees: ReadonlyMap<string, number>
): WizardClassItem[] {
  return classes.map(cls => {
    if (ownClassFee(cls.customizations) !== undefined) return cls;
    const fee = fees.get(keyOf(cls));
    return fee === undefined ? cls : withFee(cls, fee);
  });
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
