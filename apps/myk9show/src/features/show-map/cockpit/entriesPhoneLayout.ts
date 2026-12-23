/**
 * The class entries table on a phone (MYK9-2980). Where the window is narrower than lg (1024px,
 * where Show Desk is one column) AND the entries section is narrower than 42rem (a container query
 * on the section, so it follows the panel's width), each row becomes a small grid instead of seven columns, so nothing scrolls sideways:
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
 * Actions column. The window test matters: on a laptop the focused class sits beside the Shows list
 * and schedule, so its section can also be under 42rem (about 606px at 1440 wide), and that is the
 * approved table (MYK9-2968), never this card layout. From lg, or from a 42rem section, none of this
 * applies. Every class is spelled out in full (no interpolation) so Tailwind can see it. The
 * table, row and cell roles are set on the elements, because a browser drops a table's semantics
 * once its display changes.
 *
 * Large text (MYK9-3397): where the section is under 12rem (a phone at about 125% text and up; a
 * 320px phone at normal text is about 14rem), the armband cannot share a line with the dog. The
 * grip, armband and menu take one line and everything else runs full width under them, so no name
 * or status is cut off. Those classes are marked `!` to win over the 42rem ones above.
 */
export const PHONE_TABLE = 'max-lg:[@container(width<42rem)]:block';
export const PHONE_TABLE_BODY = 'max-lg:[@container(width<42rem)]:block';
/** The column headings stay for screen readers; a phone row names its parts by their content. */
export const PHONE_HEAD = 'max-lg:[@container(width<42rem)]:sr-only';
export const PHONE_ROW =
  'max-lg:[@container(width<42rem)]:relative max-lg:[@container(width<42rem)]:grid max-lg:[@container(width<42rem)]:grid-cols-[auto_minmax(0,auto)_minmax(0,auto)_minmax(0,1fr)_min(2.75rem,max(44px,13.75vw))] max-lg:[@container(width<42rem)]:items-center ' +
  'max-lg:[@container(width<12rem)]:!grid-cols-[min(2.75rem,max(44px,13.75vw))_minmax(0,1fr)_min(2.75rem,max(44px,13.75vw))]';
/** Leaves room at the left for the drag grip, which floats there on a phone. */
export const PHONE_ROW_WITH_GRIP =
  'max-lg:[@container(width<42rem)]:pl-[min(2.75rem,max(44px,13.75vw))] ' +
  'max-lg:[@container(width<12rem)]:!pl-0';
export const PHONE_GRIP_CELL =
  'max-lg:[@container(width<42rem)]:absolute max-lg:[@container(width<42rem)]:left-0 max-lg:[@container(width<42rem)]:top-1/2 max-lg:[@container(width<42rem)]:-translate-y-1/2 ' +
  'max-lg:[@container(width<12rem)]:!static max-lg:[@container(width<12rem)]:!translate-y-0 max-lg:[@container(width<12rem)]:!col-start-1 max-lg:[@container(width<12rem)]:!row-start-1';
export const PHONE_ARMBAND =
  'max-lg:[@container(width<42rem)]:col-start-1 max-lg:[@container(width<42rem)]:row-span-2 max-lg:[@container(width<42rem)]:row-start-1 ' +
  'max-lg:[@container(width<12rem)]:!col-start-2 max-lg:[@container(width<12rem)]:!row-start-1 max-lg:[@container(width<12rem)]:!row-span-1';
export const PHONE_DOG =
  'max-lg:[@container(width<42rem)]:col-span-3 max-lg:[@container(width<42rem)]:col-start-2 max-lg:[@container(width<42rem)]:row-start-1 max-lg:[@container(width<42rem)]:min-w-0 ' +
  'max-lg:[@container(width<12rem)]:!col-start-1 max-lg:[@container(width<12rem)]:!col-span-3 max-lg:[@container(width<12rem)]:!row-start-2 max-lg:[@container(width<12rem)]:!px-0 max-lg:[@container(width<12rem)]:!break-words';
/** Name and "breed · handler" share the first line on a phone. */
export const PHONE_DOG_LINE =
  'max-lg:[@container(width<42rem)]:flex max-lg:[@container(width<42rem)]:items-baseline max-lg:[@container(width<42rem)]:gap-2 ' +
  'max-lg:[@container(width<12rem)]:!flex-col max-lg:[@container(width<12rem)]:!items-start max-lg:[@container(width<12rem)]:!gap-0 max-lg:[@container(width<12rem)]:[&_div]:!whitespace-normal max-lg:[@container(width<12rem)]:[&_div]:!break-words max-lg:[@container(width<12rem)]:[&_div]:!max-w-full max-lg:[@container(width<12rem)]:[&_div]:!overflow-visible';
export const PHONE_CHECK_IN =
  'max-lg:[@container(width<42rem)]:col-span-3 max-lg:[@container(width<42rem)]:col-start-2 max-lg:[@container(width<42rem)]:row-start-2 max-lg:[@container(width<42rem)]:min-w-0 max-lg:[@container(width<42rem)]:[&_span]:min-w-0 max-lg:[@container(width<42rem)]:[&_span]:whitespace-normal ' +
  'max-lg:[@container(width<12rem)]:!col-start-1 max-lg:[@container(width<12rem)]:!col-span-3 max-lg:[@container(width<12rem)]:!row-start-3 max-lg:[@container(width<12rem)]:!px-0 max-lg:[@container(width<12rem)]:!break-words';
export const PHONE_RUN_STATUS =
  'max-lg:[@container(width<42rem)]:col-span-3 max-lg:[@container(width<42rem)]:col-start-2 max-lg:[@container(width<42rem)]:row-start-3 max-lg:[@container(width<42rem)]:min-w-0 max-lg:[@container(width<42rem)]:[&_span]:min-w-0 max-lg:[@container(width<42rem)]:[&_span]:whitespace-normal ' +
  'max-lg:[@container(width<12rem)]:!col-start-1 max-lg:[@container(width<12rem)]:!col-span-3 max-lg:[@container(width<12rem)]:!row-start-4 max-lg:[@container(width<12rem)]:!px-0 max-lg:[@container(width<12rem)]:!break-words';
export const PHONE_RESULT =
  'max-lg:[@container(width<42rem)]:col-span-3 max-lg:[@container(width<42rem)]:col-start-2 max-lg:[@container(width<42rem)]:row-start-4 max-lg:[@container(width<42rem)]:empty:py-0 ' +
  'max-lg:[@container(width<12rem)]:!col-start-1 max-lg:[@container(width<12rem)]:!col-span-3 max-lg:[@container(width<12rem)]:!row-start-5 max-lg:[@container(width<12rem)]:!px-0 max-lg:[@container(width<12rem)]:!break-words';
export const PHONE_MENU =
  'max-lg:[@container(width<42rem)]:col-start-5 max-lg:[@container(width<42rem)]:row-span-2 max-lg:[@container(width<42rem)]:row-start-1 ' +
  'max-lg:[@container(width<12rem)]:!col-start-3 max-lg:[@container(width<12rem)]:!row-start-1 max-lg:[@container(width<12rem)]:!row-span-1';
