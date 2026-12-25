import {
  getShowEntryFee,
  type ShowFeeInfo,
} from '@/components/shows/RegistrationWorkflow/PaymentStep/utils';
import { formatFee } from '@/utils/format';

interface FeeShow {
  start_date: string;
  pre_entry_fee?: number | null;
  day_of_show_fee?: number | null;
}

interface FeeClass {
  element?: string | null;
  level?: string | null;
  section?: string | null;
  name?: string | null;
  entry_fee?: number | null;
}

/** The most prices the one-page blank has room to list. */
const MAX_FEE_LINES = 4;

const VARIES = 'varies by class, see the premium list';

function priceText(prices: readonly number[]): string {
  const [first, second] = prices;
  if (first === undefined) return 'ask the trial secretary';
  if (second === undefined) return `${formatFee(first)} per class`;
  return `${formatFee(first)} or ${formatFee(second)} per class by entry date, see the premium list`;
}

const levelName = (c: FeeClass) => c.level ?? '';
const className = (c: FeeClass) =>
  [c.level, c.section === '-' ? '' : c.section, c.element || c.name].filter(Boolean).join(' ');

/** A level bought whole is named once; otherwise each of its classes is named. */
function classNames(group: readonly FeeClass[], all: readonly FeeClass[]): string[] {
  const inGroup = new Set(group.map(className));
  return [...new Set(group.map(levelName))].flatMap(level => {
    const offered = all.filter(c => levelName(c) === level).map(className);
    if (level && offered.every(name => inGroup.has(name))) return [level];
    return [...new Set(group.filter(c => levelName(c) === level).map(className))];
  });
}

/**
 * The fees a mail-in exhibitor should expect, one line per price, asked of checkout's own
 * `getShowEntryFee` for an early and a late entry (MYK9-3386). WHEN the later price starts
 * depends on the close date, the first show day, the early-discount date and the time zone, so
 * a line names both prices and leaves the dates to the premium list. No fee set means checkout
 * refuses the entry, so none is guessed. Differently priced classes get their own lines, so each
 * can be counted and totalled (MYK9-3496).
 */
export function entryFeeLines(show: FeeShow, classes: readonly FeeClass[]): string[] {
  const feeInfo: ShowFeeInfo = {
    preEntryFee: show.pre_entry_fee?.toString() ?? '',
    dayOfShowFee: show.day_of_show_fee?.toString(),
    startDate: show.start_date,
  };
  // Per class, the prices checkout can actually charge: 0 is never one (it refuses the entry).
  const pricesOf = (fee: number | undefined) => [
    ...new Set(
      [false, true].map(late => getShowEntryFee(feeInfo, fee, late)).filter(price => price > 0)
    ),
  ];
  const groups = new Map<string, FeeClass[]>();
  for (const c of classes) {
    const key = JSON.stringify(pricesOf(c.entry_fee ?? undefined));
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  if (groups.size === 0) return [priceText(pricesOf(undefined))];
  if (groups.size === 1) return [priceText(JSON.parse([...groups.keys()][0]!) as number[])];

  // The same class at two prices (two trials) cannot say which line it belongs on. Checked on
  // class names, before a whole level is collapsed to its name.
  const perGroup = [...groups.values()].flatMap(group => [...new Set(group.map(className))]);
  if (groups.size > MAX_FEE_LINES || new Set(perGroup).size !== perGroup.length) return [VARIES];
  const named = [...groups].map(([key, group]) => ({
    prices: JSON.parse(key) as number[],
    names: classNames(group, classes),
  }));
  return named
    .sort((a, b) => (a.prices[0] ?? 0) - (b.prices[0] ?? 0))
    .map(line => `${priceText(line.prices)} (${line.names.join(', ')})`);
}
