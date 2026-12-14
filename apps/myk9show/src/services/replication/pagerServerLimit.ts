/**
 * MYK9-3019: when is a short page provably the last one?
 *
 * MYK9-2252: the hosted `max_rows` can sit below the page size a pager asks for,
 * so a short page alone does not prove the server ran out. A page that was
 * FOLLOWED by more rows, though, was cut off by the server's limit or filled the
 * request, so that page length is a floor under the real limit. A later page is
 * provably the last one only when it is shorter than BOTH that floor and the page
 * size it was requested at: a full page of a smaller request is not a final page.
 * Until a page has been seen to be followed by more rows nothing is known, and
 * every pager keeps asking for the empty page, exactly as before. The id scans that
 * drive pruning never use this: a truncated id set must not look complete, so they
 * always end on an empty page.
 */
export interface PagerServerLimit {
  /**
   * Call once per non-empty page. Records that the previous page had more behind
   * it, then says whether this page (of `pageLength` rows, requested at
   * `requestedSize`) is provably the last one.
   */
  pageEndsRead(previousPageLength: number, pageLength: number, requestedSize: number): boolean;
  /** Forget what has been learned about the server. */
  reset(): void;
}

export function createPagerServerLimit(): PagerServerLimit {
  let floor = 0;
  return {
    pageEndsRead(previousPageLength, pageLength, requestedSize) {
      if (previousPageLength > floor) floor = previousPageLength;
      return pageLength > 0 && pageLength < Math.min(floor, requestedSize);
    },
    reset() {
      floor = 0;
    },
  };
}

/** What this session (one tab, one device) has learned about the server. */
const sessionLimit = createPagerServerLimit();

export const pageEndsRead = sessionLimit.pageEndsRead;

/** Tests only: forget what this session has learned about the server. */
export const resetObservedServerLimit = sessionLimit.reset;
