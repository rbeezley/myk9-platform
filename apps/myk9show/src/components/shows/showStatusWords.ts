import { getStatusDescriptor, SHOW_STATUS_VALUES } from '@/components/status';
import { SHOW_TRANSITIONS } from './useShowStatusChange';

/** "Published" alone read as if everything was posted, the premium list included. */
export const PUBLISHED_PLAIN_WORD = 'Show page is live';

/**
 * The status as one word, only when the header offers no button beside it: hiding a published
 * show lives in the show menu (MYK9-3498). On a phone that word joins the header's facts line,
 * which frees a row (MYK9-3276). Undefined while a status button needs its own row.
 */
export function plainStatusWord(status: string): string | undefined {
  const change = SHOW_TRANSITIONS[status]?.[0];
  if (change && change.next !== 'draft') return undefined;
  if (!(SHOW_STATUS_VALUES as readonly string[]).includes(status)) return status || undefined;
  return status === 'published' ? PUBLISHED_PLAIN_WORD : getStatusDescriptor('show', status).label;
}
