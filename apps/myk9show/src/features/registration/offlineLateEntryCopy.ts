/**
 * What the desk's offline late entry says when this device cannot read what it
 * needs. Each is thrown before anything is queued, so nothing was saved, and
 * each says what to do. `entrySubmitErrorMessage` shows them as they are
 * (MYK9-1823).
 */

/** Plain language for the desk: a raw storage error means nothing there. */
export const CAPACITY_UNREADABLE =
  "We couldn't check class capacity on this device. Restart the app and try again.";

/** Plain language for the desk when the show's classes or trials are not on this device. */
export const STRUCTURE_NOT_LOADED =
  "This show's classes haven't finished loading on this device. Connect to the internet and try again.";

/** MYK9-3666: a line goes over a limit on this device and the secretary has not said to enter it. */
export const LOOKS_FULL_UNANSWERED =
  'A class in this entry looks full on this device, so nothing was saved. With no internet, go back to Classes and choose Enter anyway. With internet, wait a moment and save again.';

/** The show's entries could not be read on this device before run order was assigned. */
export const SHOW_ENTRIES_UNREADABLE =
  "We couldn't read this show's entries on this device. Restart the app and try again.";
