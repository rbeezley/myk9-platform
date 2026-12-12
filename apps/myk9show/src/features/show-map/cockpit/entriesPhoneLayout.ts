/**
 * The class entries table on a phone (MYK9-2980). Where the entries section is narrower than
 * 42rem (a container query on the section, so it follows the panel's width, not the screen's),
 * each row becomes a small grid instead of seven columns, so nothing scrolls sideways:
 *
 *   [armband] Dog  breed . handler            [menu]
 *             Check-in
 *             Run status
 *             Result (only for a dog that has one)
 *
 * The parts are always stacked, never side by side: a width threshold for two columns needed three
 * fixes, and stacking cannot overflow. Each cell may wrap its words, so a narrow row never lets
 * one run under the next. The Result cell, empty for a dog without one, keeps its place in the
 * accessibility tree and only loses its height (`empty:py-0`), so the Actions cell stays in the
 * Actions column. From 42rem none of this applies and the table is the approved laptop layout
 * (MYK9-2968). Every class is spelled out in full (no interpolation) so Tailwind can see it. The
 * table, row and cell roles are set on the elements, because a browser drops a table's semantics
 * once its display changes.
 */
export const PHONE_TABLE = '[@container(width<42rem)]:block';
export const PHONE_TABLE_BODY = '[@container(width<42rem)]:block';
/** The column headings stay for screen readers; a phone row names its parts by their content. */
export const PHONE_HEAD = '[@container(width<42rem)]:sr-only';
export const PHONE_ROW =
  '[@container(width<42rem)]:relative [@container(width<42rem)]:grid [@container(width<42rem)]:grid-cols-[auto_minmax(0,auto)_minmax(0,auto)_minmax(0,1fr)_2.75rem] [@container(width<42rem)]:items-center';
/** Leaves room at the left for the drag grip, which floats there on a phone. */
export const PHONE_ROW_WITH_GRIP = '[@container(width<42rem)]:pl-11';
export const PHONE_GRIP_CELL =
  '[@container(width<42rem)]:absolute [@container(width<42rem)]:left-0 [@container(width<42rem)]:top-1/2 [@container(width<42rem)]:-translate-y-1/2';
export const PHONE_ARMBAND =
  '[@container(width<42rem)]:col-start-1 [@container(width<42rem)]:row-span-2 [@container(width<42rem)]:row-start-1';
export const PHONE_DOG =
  '[@container(width<42rem)]:col-span-3 [@container(width<42rem)]:col-start-2 [@container(width<42rem)]:row-start-1 [@container(width<42rem)]:min-w-0';
/** Name and "breed · handler" share the first line on a phone. */
export const PHONE_DOG_LINE =
  '[@container(width<42rem)]:flex [@container(width<42rem)]:items-baseline [@container(width<42rem)]:gap-2';
export const PHONE_CHECK_IN =
  '[@container(width<42rem)]:col-span-3 [@container(width<42rem)]:col-start-2 [@container(width<42rem)]:row-start-2 [@container(width<42rem)]:min-w-0 [@container(width<42rem)]:[&_span]:min-w-0 [@container(width<42rem)]:[&_span]:whitespace-normal';
export const PHONE_RUN_STATUS =
  '[@container(width<42rem)]:col-span-3 [@container(width<42rem)]:col-start-2 [@container(width<42rem)]:row-start-3 [@container(width<42rem)]:min-w-0 [@container(width<42rem)]:[&_span]:min-w-0 [@container(width<42rem)]:[&_span]:whitespace-normal';
export const PHONE_RESULT =
  '[@container(width<42rem)]:col-span-3 [@container(width<42rem)]:col-start-2 [@container(width<42rem)]:row-start-4 [@container(width<42rem)]:empty:py-0';
export const PHONE_MENU =
  '[@container(width<42rem)]:col-start-5 [@container(width<42rem)]:row-span-2 [@container(width<42rem)]:row-start-1';
