/**
 * MYK9-3019: when is a short page provably the last one?
 *
 * MYK9-2252: the hosted `max_rows` can sit below the page size a pager asks for,
 * so a short page alone does not prove the server ran out. A page that was
 * FOLLOWED by more rows, though, was cut off by the server's limit or filled the
 * request, so that page length is a floor under the real limit. A later page is
 * provably the last one only when it is shorter than BOTH that floor and the page
 * size it was requested at: a full page of a smaller request is not a final page.
 * MYK9-3234: the floor starts at HOSTED_MAX_ROWS_FLOOR, so a short page ends a read
 * without an empty confirming request (about 12% of startup requests). If a page
 * shorter than its request is ever followed by more rows, the server limit was
 * lowered: the floor drops to that length and an error is logged. The id scans that
 * drive pruning never use pageEndsRead: a truncated id set must not look complete,
 * so they always end on an empty page, but they report followed pages through
 * observeFollowedPage so a lowered limit is noticed there too.
 */
import { logger } from '@/utils/logger';

/**
 * Hosted Max rows is at least 1000: a prod read with limit=1000 returned
 * Content-Range 0-999 (gateway logs, 2026-12-18). If the dashboard setting is
 * ever lowered, change it here first.
 */
export const HOSTED_MAX_ROWS_FLOOR = 1000;
export interface PagerServerLimit {
  /**
   * Call once per non-empty page. Records that the previous page had more behind
   * it, then says whether this page (of `pageLength` rows, requested at
   * `requestedSize`) is provably the last one.
   */
  pageEndsRead(previousPageLength: number, pageLength: number, requestedSize: number): boolean;
  /** Same learning as pageEndsRead, for loops that always end on an empty page. */
  observeFollowedPage(previousPageLength: number, requestedSize: number): void;
  /** Forget what has been learned about the server. */
  reset(): void;
}

export function createPagerServerLimit(initialFloor = 0): PagerServerLimit {
  let floor = initialFloor;
  const observe = (previousPageLength: number, requestedSize: number) => {
    if (previousPageLength <= 0) return;
    if (previousPageLength < requestedSize) {
      // A short page that more rows followed: the server capped it exactly here.
      if (previousPageLength < floor) {
        logger.error(
          `Hosted PostgREST max_rows is below the assumed floor: assumed ${floor}, observed ${previousPageLength}`
        );
      }
      floor = previousPageLength;
      return;
    }
    if (previousPageLength > floor) floor = previousPageLength;
  };
  return {
    pageEndsRead(previousPageLength, pageLength, requestedSize) {
      observe(previousPageLength, requestedSize);
      return pageLength > 0 && pageLength < Math.min(floor, requestedSize);
    },
    observeFollowedPage: observe,
    reset() {
      floor = initialFloor;
    },
  };
}

/** What this session (one tab, one device) has learned about the server. */
const sessionLimit = createPagerServerLimit(HOSTED_MAX_ROWS_FLOOR);

export const pageEndsRead = sessionLimit.pageEndsRead;
export const observeFollowedPage = sessionLimit.observeFollowedPage;

/** Tests only: forget what this session has learned about the server. */
export const resetObservedServerLimit = sessionLimit.reset;
