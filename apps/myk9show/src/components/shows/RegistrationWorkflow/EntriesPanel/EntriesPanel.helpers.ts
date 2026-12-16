/**
 * Pure grouping and arithmetic for the wizard's "Your entries" panel.
 *
 * The panel is READ-ONLY over state the wizard already holds: the cart store's
 * items and the replicated dog / class / trial records the class-selection step
 * already loaded. Nothing here reads Supabase, so the panel adds no path that
 * bypasses replication.
 */

import type { CartItemWithDetails } from '@/store/cartStore';
import { formatWeekdayShort } from '@/lib/format/dates';
import {
  calculatePlatformFeeCents,
  formatCartCurrency,
  type PlatformFeeRates,
} from '@/store/cartStore.helpers';
import {
  buildClassDisambiguator,
  buildTrialDayDisambiguator,
  type ClassIdentity,
} from '@/features/_shared/classLabel';
import type { PaymentMethod } from '@/types/show-registration-types';
import { FREE_ENTRY_AMOUNT_LABEL } from '@/utils/entryAmountOwed';
import { availabilityPlaceholder } from '../PaymentStep/types';
import type { FeeBreakdownItem, FeeCalculationResult } from '../PaymentStep/types';

/** Minimal dog shape — `useDogStoreCompat` rows satisfy it structurally. */
export interface PanelDog {
  id: string;
  name?: string | null | undefined;
  callName?: string | null | undefined;
}

/** Minimal class shape — `useClassStoreCompat` rows satisfy it structurally. */
export interface PanelClass {
  id: string;
  trialId?: string | null | undefined;
  element?: string | null | undefined;
  level?: string | null | undefined;
  /** AKC Novice A/B, UKC A/B — part of a class's identity, not decoration. */
  section?: string | null | undefined;
  className?: string | null | undefined;
}

/** Minimal trial shape — `useTrialStore` rows satisfy it structurally. */
export interface PanelTrial {
  id: string;
  name?: string | null | undefined;
  /** Bare `YYYY-MM-DD` DATE column; formatted calendar-safe, never as an instant. */
  trialDate?: string | null | undefined;
}

/** One class a dog is entered in. */
export interface PanelClassLine {
  /**
   * `dogId:classId` — the SAME composite key `reconcileCartToSelections` and
   * the payment step's `removingLineKey` already use, so a row here and a
   * pending removal there cannot address different things.
   */
  lineKey: string;
  classId: string;
  /**
   * Abbreviated trial day ("Sat"), or '' when the trial's date is unknown.
   * Carries the trial's own name too ("Sat · Saturday Trial 2") when another
   * trial in the group shares its date — otherwise two same-day trials'
   * identical classes ("Vehicle Novice B") would read as one line twice
   * (MYK9-832 #10).
   */
  dayLabel: string;
  label: string;
  feeCents: number;
}

/** One dog's block in the panel. A selected dog with no classes has `lines: []`. */
export interface PanelDogGroup {
  dogId: string;
  dogName: string;
  lines: PanelClassLine[];
}

function dogLabel(dog: PanelDog | undefined): string {
  return dog?.callName || dog?.name || 'Dog';
}

function classIdentity(klass: PanelClass): ClassIdentity {
  return {
    name: klass.className,
    element: klass.element,
    level: klass.level,
    section: klass.section,
  };
}

/**
 * What names this class to the exhibitor.
 *
 * The section is part of the identity: without it Container Novice A and
 * Container Novice B render identically, both in the panel and in the remove
 * confirmation that asks "Remove <class> from this entry?" (Codex #2210 P2).
 *
 * The remaining case — two classes sharing element, level AND section, told
 * apart only by their stored names — is delegated to `buildClassDisambiguator`,
 * the same collision-gated rule the class chips and the public premium use. It
 * is deliberately NOT re-implemented here: applied ungated, that rule rewrote 14
 * of 24 real labels and published fixture names such as "Advanced Load 2 Class
 * 1" to exhibitors (LESSONS `label-rule-vs-real-columns`). A third copy of the
 * rule is a third chance to drift on the screen the money is quoted on.
 */
function classLabel(
  item: CartItemWithDetails,
  klass: PanelClass | undefined,
  disambiguate: (cls: ClassIdentity) => string
): string {
  const extra = klass ? disambiguate(classIdentity(klass)) : '';
  const fromStore = [klass?.element, klass?.level, klass?.section, extra].filter(Boolean).join(' ');
  if (fromStore) return fromStore;
  return klass?.className || item.class?.name || 'Class';
}

function resolveTrialId(item: CartItemWithDetails, klass: PanelClass | undefined): string {
  return klass?.trialId || item.class?.trial_id || '';
}

/**
 * Group cart rows into one block per dog, each line carrying the trial day, the
 * class level and the fee in integer cents.
 *
 * Dogs are ordered by `selectedDogIds` (the order the exhibitor picked them),
 * with any dog that has cart rows but is no longer selected appended rather
 * than dropped — its fees are still in the cart and still in the total.
 * Lines within a dog are ordered by trial date, then by label.
 */
export function groupCartByDogAndDay(
  cartItems: readonly CartItemWithDetails[],
  dogsById: ReadonlyMap<string, PanelDog>,
  classesById: ReadonlyMap<string, PanelClass>,
  trialsById: ReadonlyMap<string, PanelTrial>,
  selectedDogIds: readonly string[] = []
): PanelDogGroup[] {
  const order: string[] = [...selectedDogIds];
  const linesByDog = new Map<string, Array<PanelClassLine & { sortKey: string }>>();

  // One disambiguator per trial, over the classes of that trial actually in
  // the cart. `buildClassDisambiguator` is a single-trial contract: a Saturday
  // and a Sunday "Interior Advanced" are already told apart by their day label,
  // and a cart-wide collision test would publish one of their stored names.
  const identitiesByTrial = new Map<string, ClassIdentity[]>();
  for (const item of cartItems) {
    const klass = item.class_id ? classesById.get(item.class_id) : undefined;
    if (!klass) continue;
    const trialId = resolveTrialId(item, klass);
    const identities = identitiesByTrial.get(trialId);
    if (identities) identities.push(classIdentity(klass));
    else identitiesByTrial.set(trialId, [classIdentity(klass)]);
  }
  const disambiguatorsByTrial = new Map(
    [...identitiesByTrial].map(([trialId, identities]) => [
      trialId,
      buildClassDisambiguator(identities),
    ])
  );
  const disambiguate = (item: CartItemWithDetails, klass: PanelClass | undefined) =>
    disambiguatorsByTrial.get(resolveTrialId(item, klass)) ?? (() => '');

  // Same-day trial names, gated on collision exactly like the class-name
  // disambiguator above — MYK9-832 #10. Scoped to the trials actually
  // represented in this cart, matching `identitiesByTrial`'s own scope: a
  // same-day trial with nothing in the cart creates no visible duplicate to
  // disambiguate.
  const cartTrialIds = new Set(
    [...identitiesByTrial.keys()].filter(trialId => trialsById.has(trialId))
  );
  const trialDayDisambiguate = buildTrialDayDisambiguator(
    [...cartTrialIds].map(trialId => {
      const trial = trialsById.get(trialId);
      return { trialId, trialDate: trial?.trialDate, trialName: trial?.name };
    })
  );

  for (const item of cartItems) {
    if (!item.dog_id || !item.class_id) continue;
    if (!order.includes(item.dog_id)) order.push(item.dog_id);
    const klass = classesById.get(item.class_id);
    const trialId = resolveTrialId(item, klass);
    const trial = trialsById.get(trialId);
    const label = classLabel(item, klass, disambiguate(item, klass));
    const trialSuffix = trialDayDisambiguate(trialId);
    const dayLabel = formatWeekdayShort(trial?.trialDate);
    const line = {
      lineKey: `${item.dog_id}:${item.class_id}`,
      classId: item.class_id,
      dayLabel: trialSuffix ? `${dayLabel} · ${trialSuffix}` : dayLabel,
      label,
      feeCents: item.entry_fee_cents,
      sortKey: `${trial?.trialDate ?? '9999-99-99'}|${label}`,
    };
    const existing = linesByDog.get(item.dog_id);
    if (existing) existing.push(line);
    else linesByDog.set(item.dog_id, [line]);
  }

  return order.map(dogId => ({
    dogId,
    dogName: dogLabel(dogsById.get(dogId)),
    lines: (linesByDog.get(dogId) ?? [])
      .slice()
      .sort((a, b) => a.sortKey.localeCompare(b.sortKey))
      .map(({ sortKey: _sortKey, ...line }) => line),
  }));
}

/**
 * Project the wizard's fee breakdown into the cart-row shape the grouper reads.
 *
 * The panel itemises what `calculateTotalFees` totalled, NOT what the cart
 * store happens to hold, for two reasons. The breakdown is the figure the Next
 * gate (`liveTotalFees`) and the payment step already use, so a panel fed from
 * it cannot disagree with the amount due (design.md decision 3 — MYK9-367 was
 * exactly that class of bug). And it is the only source that covers the staff
 * flows, where selections are local and no cart row is ever written.
 *
 * `entry_fee_cents` is the breakdown's dollars rounded to integer cents once,
 * here, so every downstream sum stays in cents.
 */
export function cartItemsFromFeeBreakdown(
  breakdown: readonly FeeBreakdownItem[]
): CartItemWithDetails[] {
  return breakdown.flatMap(dog =>
    dog.classes.map(klass => ({
      id: `${dog.dogId}:${klass.classId}`,
      cart_id: '',
      dog_id: dog.dogId,
      class_id: klass.classId,
      handler_id: null,
      handler_name: null,
      entry_fee_cents: Math.round(klass.fee * 100),
      junior_fee_declared: false,
      jump_height: null,
      special_requests: null,
      created_at: '',
      class: {
        id: klass.classId,
        name: klass.className,
        level: null,
        trial_id: '',
      },
    }))
  );
}

/** Entry-fee total across every dog, in integer cents. */
export function sumPanelFeeCents(groups: readonly PanelDogGroup[]): number {
  return groups.reduce(
    (total, group) => total + group.lines.reduce((sum, line) => sum + line.feeCents, 0),
    0
  );
}

/** How many classes are in the cart — the bar's "N classes" count. */
export function countPanelLines(groups: readonly PanelDogGroup[]): number {
  return groups.reduce((count, group) => count + group.lines.length, 0);
}

/** Inputs to the payment-step money block. */
export interface PaymentTotalsInput {
  paymentMethod: PaymentMethod | '';
  feeCalculation: FeeCalculationResult;
  capacityReady: boolean;
  rates: PlatformFeeRates;
}

/** The payment-step money block. */
export interface PaymentTotals {
  isWaived: boolean;
  /**
   * MYK9-832 #11: `secretary_paid` means the money is already in hand (a
   * mail-in check, cash from a walk-up) — it is the one method where the fee
   * is settled, not owed, so "Total due" must not keep quoting it as
   * outstanding the way it does for check/cash "pay at show".
   */
  isSecretaryReceived: boolean;
  /**
   * MYK9-2149: "Use the money already on this form": nothing was received, so the total is
   * never quoted as "(Received)"; it is labelled as the form's money.
   */
  isFormMoney?: boolean | undefined;
  /** True when the service fee applies: card, payable, and availability known. */
  isPayableCard: boolean;
  entryFeeCents: number;
  serviceFeeCents: number;
  amountDueCents: number;
  /** Payment is due but no method is chosen yet. */
  requiresPaymentMethod: boolean;
}

/**
 * The payment step's amount due.
 *
 * Lifted VERBATIM out of `PaymentSummaryCard`, which this panel retires — the
 * predicate (`capacityReady && !isWaived && credit_card && entryFeeCents > 0`)
 * and the cent rounding are the ones that shipped, not a re-derivation. The
 * arithmetic itself still belongs to `calculatePlatformFeeCents`; nothing here
 * re-implements it.
 */
export function computePaymentTotals({
  paymentMethod,
  feeCalculation,
  capacityReady,
  rates,
}: PaymentTotalsInput): PaymentTotals {
  const isWaived = paymentMethod === 'waived';
  const isSecretaryReceived = paymentMethod === 'secretary_paid';
  const entryFeeCents = Math.round(feeCalculation.total * 100);
  const isPayableCard =
    capacityReady && !isWaived && paymentMethod === 'credit_card' && entryFeeCents > 0;
  const serviceFeeCents = isPayableCard ? calculatePlatformFeeCents(entryFeeCents, rates) : 0;
  const amountDueCents = entryFeeCents + serviceFeeCents;
  return {
    isWaived,
    isSecretaryReceived,
    ...(paymentMethod === 'form_money' ? { isFormMoney: true } : {}),
    isPayableCard,
    entryFeeCents,
    serviceFeeCents,
    amountDueCents,
    requiresPaymentMethod: capacityReady && !isWaived && amountDueCents > 0 && !paymentMethod,
  };
}

export interface AmountDueInput {
  /** Overrides the availability copy when another read is the reason. */
  placeholder?: string | undefined;
  capacityReady: boolean;
  capacityUnavailable?: boolean | undefined;
  /** Payment step only. Absent = the headline is entry fees. */
  totals?: PaymentTotals | undefined;
  /** Used when `totals` is absent (every step before payment). */
  entryFeeCents: number;
  /** How many fee lines the entry has. Zero costs $0.00 whatever capacity says. */
  classCount: number;
  /**
   * MYK9-1966: the desktop row already reads "Entry fees" when the form's money is chosen,
   * so it takes the same amount without the "in fees" suffix the phone headline needs.
   */
  omitFormMoneySuffix?: boolean | undefined;
}

/**
 * The one derivation of the headline money string.
 *
 * The phone bar and the desktop totals block render the same entry at two
 * widths, so two derivations is two chances to disagree — and they did: the bar
 * formatted `amountDueCents` unconditionally, quoting $30.00 for a waived entry
 * whose Details block said "$0.00 (Waived)", and a dollar figure while Details
 * said "Checking availability". Both now call this.
 */
export function formatAmountDue({
  capacityReady,
  capacityUnavailable,
  placeholder,
  totals,
  entryFeeCents,
  classCount,
  omitFormMoneySuffix,
}: AmountDueInput): string {
  // An empty entry costs $0.00 however availability resolves, so the placeholder
  // would be withholding a number that is already known — and the dog-selection
  // step, where nothing is chosen yet, is exactly where capacity is unread.
  if (classCount === 0) return formatCartCurrency(0);
  // Capacity next: with lines on the entry, no figure is trustworthy until read.
  if (!capacityReady) return placeholder ?? availabilityPlaceholder(capacityUnavailable);
  if (totals?.isWaived) return FREE_ENTRY_AMOUNT_LABEL;
  const amount = formatCartCurrency(totals ? totals.amountDueCents : entryFeeCents);
  // MYK9-832 #11: "Total due" otherwise kept quoting a check-in-hand amount as
  // still owed once the secretary marked it Already Received.
  if (totals?.isSecretaryReceived) return `${amount} (Received)`;
  // MYK9-1966: the figure is the entry fees, not what the form holds (the banner and the
  // receipt carry the server's balance), so it never claims the fee is money on the form. Short, so the phone bar never clips it.
  if (totals?.isFormMoney) return omitFormMoneySuffix ? amount : `${amount} in fees`;
  return amount;
}

export interface BarAmountNote {
  /** Small words that follow the headline amount: "entry fees" when it is only the class fees. */
  suffix: string | null;
  /** Second line under the headline: names the fees folded into a card total. */
  includes: string | null;
}

/**
 * What the phone bar says about its headline amount (MYK9-3151).
 *
 * Two $30 classes read $60.00 on the Classes step and $64.20 on a card payment.
 * The bar labels the first as entry fees and, when the second carries the card
 * fees, says so beside the total, from the same `computePaymentTotals` figures
 * the Details block itemises. Placeholders, waived, received and form-money
 * headlines already say what they are, so they get no extra words.
 */
export function getBarAmountNote({
  capacityReady,
  classCount,
  totals,
}: {
  capacityReady: boolean;
  classCount: number;
  totals?: PaymentTotals | undefined;
}): BarAmountNote {
  const none: BarAmountNote = { suffix: null, includes: null };
  if (!capacityReady || classCount === 0) return none;
  if (!totals) return { suffix: 'entry fees', includes: null };
  if (totals.isWaived || totals.isSecretaryReceived || totals.isFormMoney) return none;
  if (totals.isPayableCard && totals.serviceFeeCents > 0) {
    return {
      suffix: null,
      includes: `Includes ${formatCartCurrency(totals.serviceFeeCents)} in fees`,
    };
  }
  return totals.amountDueCents > 0 ? { suffix: 'entry fees', includes: null } : none;
}
