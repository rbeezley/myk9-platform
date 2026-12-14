/**
 * MYK9-3019: when is a short page provably the last one?
 *
 * MYK9-2252: the hosted `max_rows` can sit below the page size a pager asks for,
 * so a short page alone does not prove the server ran out. A page that was
 * FOLLOWED by more rows, though, was cut off by the server's limit or filled the
 * request, so that page length is a floor under the real limit. Any later page
 * shorter than that floor cannot have been truncated, so it is the last page and
 * the empty confirmation request can be skipped. Until a page has been seen to be
 * followed by more rows nothing is known, and every pager keeps asking for the
 * empty page, exactly as before.
 */
let observedLimitFloor = 0;

/** A page of `length` rows was followed by a page with rows in it. */
export function notePageHadMoreBehindIt(length: number): void {
  if (length > observedLimitFloor) observedLimitFloor = length;
}

/** True only when a page of `length` rows is shorter than a limit the server has shown. */
export function isProvablyLastPage(length: number): boolean {
  return length > 0 && length < observedLimitFloor;
}

/** Tests only: forget what this session has learned about the server. */
export function resetObservedServerLimit(): void {
  observedLimitFloor = 0;
}

/**
 * One call per non-empty page: records that the previous page had more behind it,
 * then says whether this page is provably the last one.
 */
export function pageEndsRead(previousPageLength: number, pageLength: number): boolean {
  if (previousPageLength > 0) notePageHadMoreBehindIt(previousPageLength);
  return isProvablyLastPage(pageLength);
}
