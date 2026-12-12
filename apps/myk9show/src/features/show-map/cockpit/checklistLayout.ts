/**
 * When the class checklist has room for its full form (MYK9-2968, owner 2026-12-12): the labelled
 * bar and a next-step area of their own. Below either bound it is one line above the entries.
 *
 * Width is the class panel's own, so the Shows list and the resizable schedule beside it count.
 * Height is the window's: a pinned panel must keep six whole entry rows in view at the full form's
 * height, which a 1280x800 or 1440x900 laptop does not; a desktop monitor does. Measured by
 * showDeskEntriesAboveFold.spec.ts.
 */
export const FULL_CHECKLIST_MIN_WIDTH = 600;
export const FULL_CHECKLIST_HEIGHT_QUERY = '(min-height: 1000px)';
