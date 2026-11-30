/**
 * Plain-text helpers shared by the alert detail wording (MYK9-2538 PR 2b):
 * markup stripping, identifier removal, the length cap and money. Pure.
 */
import { formatCents } from '@/lib/format/cents';

/** Longest value a detail line renders before truncating at a word boundary. */
export const DETAIL_VALUE_MAX_CHARS = 240;

/**
 * Values can arrive as rendered markup (production alerts store serialized
 * HTML under an `html` key) or as nested objects. Show the sentence, never the
 * serialization, and never `[object Object]`.
 *
 * The tag pattern deliberately requires a letter after `<`, so prose such as
 * "cpu < 80 and mem > 90" survives while `<p>` / `</code>` / `<br/>` do not.
 */
export function toPlainText(value: unknown): string {
  let text: string;
  if (value !== null && typeof value === 'object') {
    try {
      text = JSON.stringify(value);
    } catch {
      text = String(value);
    }
  } else {
    text = String(value);
  }

  return text
    .replace(/<\/?[a-z][^>]*>/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const STRIPE_ID = '(?:pi|ch|tr|re|acct|evt|cs|po|py|in|sub|cus)_[A-Za-z0-9]{2,}';
const ID_TOKEN = `(?:${UUID}|${STRIPE_ID})`;
const ID_TOKEN_G = new RegExp(`\\b${ID_TOKEN}\\b`, 'gi');
const ID_ONLY = new RegExp(`^${ID_TOKEN}$`, 'i');
/** A prefix that is also an everyday word needs a digit or capital to count as an id. */
const AMBIGUOUS_ID = /^(?:in|re|sub|po|py)_[a-z]+$/;

function isIdToken(token: string): boolean {
  return !AMBIGUOUS_ID.test(token);
}

/** The value is nothing but one identifier (a UUID or a Stripe-style id). */
export function isIdValue(value: string): boolean {
  const trimmed = value.trim();
  return ID_ONLY.test(trimmed) && isIdToken(trimmed);
}

/**
 * Remove identifiers from text, together with a parenthesis or `<code>`
 * element the id was the only content of ("(show <code>uuid</code>)"), and tidy
 * what is left behind. Amounts and names are never touched.
 */
export function stripIds(text: string): string {
  const realId = (match: string) => {
    const token = match.match(new RegExp(ID_TOKEN, 'i'))?.[0];
    return token !== undefined && isIdToken(token);
  };
  const wrapped = new RegExp(
    `\\(\\s*(?:[a-z]+\\s+)?(?:<code>\\s*)?${ID_TOKEN}(?:\\s*</code>)?\\s*\\)|<code>\\s*${ID_TOKEN}\\s*</code>`,
    'gi'
  );
  return text
    .replace(wrapped, match => (realId(match) ? '' : match))
    .replace(ID_TOKEN_G, match => (isIdToken(match) ? '' : match));
}

/** Cut at a word boundary with an ellipsis once the text passes the cap. */
export function cap(text: string): string {
  if (text.length <= DETAIL_VALUE_MAX_CHARS) return text;
  const slice = text.slice(0, DETAIL_VALUE_MAX_CHARS);
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace > DETAIL_VALUE_MAX_CHARS / 2 ? slice.slice(0, lastSpace) : slice;
  return `${cut.replace(/[\s,;:]+$/, '')}…`;
}

/** Markup and identifiers out, spacing tidied; "" when nothing readable is left. */
export function plainSentence(value: string): string {
  return toPlainText(stripIds(value))
    .replace(/\s+([.,;:!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/** A string value as capped plain text without identifiers, or null. */
export function proseOf(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = plainSentence(value);
  return text ? cap(text) : null;
}

/** Dollars with the minus in front of the sign: `-$2.50`, never `$-2.50`. */
export function formatMoney(cents: number): string {
  return cents < 0 ? `-${formatCents(-cents)}` : formatCents(cents);
}
