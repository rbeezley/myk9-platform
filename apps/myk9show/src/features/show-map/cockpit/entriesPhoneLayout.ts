/**
 * The class entries table on a phone (MYK9-2980). Where the entries section is narrower than
 * 42rem (a container query on the section, so it follows the panel's width, not the screen's),
 * each row becomes a small grid instead of seven columns, so nothing scrolls sideways:
 *
 *   [armband] Dog  breed · handler            [menu]
 *             Check-in   Run status
 *             Result (only for a dog that has one)
 *
 * Where the section is under 20rem the run status drops to its own line under the check-in, because
 * one line cannot hold both (a phone's page and panel padding leave a section well under 375px).
 * The two status cells may wrap their words on a phone, so a narrow row never lets one run under
 * the next. The Result cell, empty for a dog without one, keeps its place in the accessibility
 * tree and only loses its height (`empty:py-0`), so the Actions cell stays in the Actions column.
 * From 42rem none of this applies and the table is the approved laptop layout (MYK9-2968).
 * Every class is spelled out in full (no interpolation) so Tailwind can see it. The table, row and cell roles are
 * set on the elements, because a browser drops a table's semantics once its display changes.
 */
export const PHONE_TABLE = '[@container(max-width:41.99rem)]:block';
export const PHONE_TABLE_BODY = '[@container(max-width:41.99rem)]:block';
/** The column headings stay for screen readers; a phone row names its parts by their content. */
export const PHONE_HEAD = '[@container(max-width:41.99rem)]:sr-only';
export const PHONE_ROW =
  '[@container(max-width:41.99rem)]:relative [@container(max-width:41.99rem)]:grid [@container(max-width:41.99rem)]:grid-cols-[auto_minmax(0,auto)_minmax(0,auto)_minmax(0,1fr)_2.75rem] [@container(max-width:41.99rem)]:items-center';
/** Leaves room at the left for the drag grip, which floats there on a phone. */
export const PHONE_ROW_WITH_GRIP = '[@container(max-width:41.99rem)]:pl-11';
export const PHONE_GRIP_CELL =
  '[@container(max-width:41.99rem)]:absolute [@container(max-width:41.99rem)]:left-0 [@container(max-width:41.99rem)]:top-1/2 [@container(max-width:41.99rem)]:-translate-y-1/2';
export const PHONE_ARMBAND =
  '[@container(max-width:41.99rem)]:col-start-1 [@container(max-width:41.99rem)]:row-span-2 [@container(max-width:41.99rem)]:row-start-1';
export const PHONE_DOG =
  '[@container(max-width:41.99rem)]:col-span-3 [@container(max-width:41.99rem)]:col-start-2 [@container(max-width:41.99rem)]:row-start-1 [@container(max-width:41.99rem)]:min-w-0';
/** Name and "breed · handler" share the first line on a phone. */
export const PHONE_DOG_LINE =
  '[@container(max-width:41.99rem)]:flex [@container(max-width:41.99rem)]:items-baseline [@container(max-width:41.99rem)]:gap-2';
export const PHONE_CHECK_IN =
  '[@container(max-width:41.99rem)]:col-start-2 [@container(max-width:41.99rem)]:row-start-2 [@container(max-width:41.99rem)]:min-w-0 [@container(max-width:41.99rem)]:[&_span]:min-w-0 [@container(max-width:41.99rem)]:[&_span]:whitespace-normal [@container(max-width:19.99rem)]:col-span-3';
export const PHONE_RUN_STATUS =
  '[@container(max-width:41.99rem)]:min-w-0 [@container(max-width:41.99rem)]:[&_span]:min-w-0 [@container(max-width:41.99rem)]:[&_span]:whitespace-normal [@container(min-width:20rem)_and_(max-width:41.99rem)]:col-start-3 [@container(min-width:20rem)_and_(max-width:41.99rem)]:row-start-2 [@container(max-width:19.99rem)]:col-span-3 [@container(max-width:19.99rem)]:col-start-2 [@container(max-width:19.99rem)]:row-start-3';
export const PHONE_RESULT =
  '[@container(max-width:41.99rem)]:col-span-3 [@container(max-width:41.99rem)]:col-start-2 [@container(max-width:41.99rem)]:empty:py-0 [@container(min-width:20rem)_and_(max-width:41.99rem)]:row-start-3 [@container(max-width:19.99rem)]:row-start-4';
export const PHONE_MENU =
  '[@container(max-width:41.99rem)]:col-start-5 [@container(max-width:41.99rem)]:row-span-2 [@container(max-width:41.99rem)]:row-start-1';
