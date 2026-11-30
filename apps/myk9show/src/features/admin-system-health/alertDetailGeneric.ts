/**
 * The generic humanizer for alert detail keys the wording does not know by name
 * (MYK9-2538 PR 2b). The only operator reads this text, so a key nobody mapped
 * is shown in plain words ("Refunded amount: $12.50", "Reason: lost or stolen
 * card"), never as a raw field name and never as an identifier.
 *
 * One level of nested object is shown as its pairs; deeper nesting, arrays of
 * objects and anything unprintable is left to the "Technical details" panel.
 */
import { cap, formatMoney, isIdValue, toPlainText } from './alertDetailPlain';

type Detail = Record<string, unknown>;

/** A key whose value is an identifier (or a list of them): never in the sentence. */
export function isIdKey(key: string): boolean {
  return /(?:_ids?|[a-z0-9]Ids?|^ids?)$/.test(key);
}

/** Timestamps and internal bookkeeping a person cannot act on. */
function isInternalKey(key: string): boolean {
  return /(?:_at|[a-z0-9]At)$/.test(key) || key === 'lifecycle' || key === 'live_subject';
}

function isCentsKey(key: string): boolean {
  return /(?:_cents|[a-z0-9]Cents)$/.test(key);
}

/** `refundedAmountCents` -> `refunded amount`; `failure_category` -> `failure category`. */
function words(key: string): string {
  const withoutCents = isCentsKey(key) ? key.replace(/(?:_cents|Cents)$/, '') : key;
  return (
    withoutCents
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase() || 'amount'
  );
}

function sentenceCase(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Lower-case words joined by underscores or hyphens read as a code. */
const CODE_VALUE = /^[a-z0-9]+(?:[_-][a-z0-9]+)+$/;

function scalarText(key: string, value: unknown): string | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    return isCentsKey(key) ? formatMoney(value) : String(value);
  }
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || isIdValue(trimmed)) return null;
  if (isCentsKey(key) && /^-?\d+$/.test(trimmed)) return formatMoney(Number(trimmed));
  if (CODE_VALUE.test(trimmed)) return trimmed.replace(/[_-]+/g, ' ');
  const text = toPlainText(trimmed);
  return text ? cap(text) : null;
}

/** The value as words, or null when it is an id, empty or unprintable here. */
function valueText(key: string, value: unknown, skipNested: boolean): string | null {
  if (Array.isArray(value)) {
    const items = value
      .map(item => scalarText(key, item))
      .filter((item): item is string => item !== null);
    const allPrintable = items.length === value.length && items.length > 0;
    return allPrintable ? cap(items.join(', ')) : null;
  }
  if (value !== null && typeof value === 'object') {
    if (skipNested) return null;
    const pairs = Object.entries(value as Detail)
      .filter(([k]) => !isIdKey(k) && !isInternalKey(k))
      .map(([k, v]) => {
        const text = scalarText(k, v);
        return text === null ? null : `${words(k)} ${text}`;
      })
      .filter((pair): pair is string => pair !== null);
    return pairs.length > 0 ? cap(pairs.join(', ')) : null;
  }
  return scalarText(key, value);
}

/** "Refunded amount: $12.50" for one key, or null when it has nothing to say. */
export function humanizeDetailEntry(
  key: string,
  value: unknown,
  skipNested = false
): string | null {
  if (isIdKey(key) || isInternalKey(key)) return null;
  const text = valueText(key, value, skipNested);
  return text === null ? null : `${sentenceCase(words(key))}: ${text}`;
}

/** Every entry whose key is not in `handled`, humanized, in the object's own order. */
/** `skipNested`: a row with prose leaves out nested objects, which repeat the prose's figures. */
export function humanizeRemainingDetail(
  detail: Detail,
  handled: ReadonlySet<string>,
  skipNested = false
): string[] {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(detail)) {
    if (handled.has(key)) continue;
    const part = humanizeDetailEntry(key, value, skipNested);
    if (part) parts.push(part);
  }
  return parts;
}
