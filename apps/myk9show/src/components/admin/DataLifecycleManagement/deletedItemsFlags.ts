/**
 * The Deleted Items page restores and nothing else (owner, 2026-11-28, MYK9-2556:
 * "Restore only"). The permanent-delete code (row Delete button, "Delete Forever"
 * dialog and explainer) is kept behind this switch rather than removed. A person
 * can still be deleted for good from Users ("Delete permanently…"), which does
 * not depend on this flag.
 */
export const ALLOW_PERMANENT_DELETE = false;
