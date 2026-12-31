/**
 * Plain words for offline and app-update messages (MYK9-1818). The word list lives in
 * docs/reference/ui-vocabulary.md, "Offline and updates". Only sentences that appear in more
 * than one file are held here; one-off sentences stay next to the code that shows them.
 */

/** The button and menu label for getting the newest version of the app. */
export const UPDATE_THE_APP_LABEL = 'Update the app';

/** The button for starting the app again when nothing new is being applied (never "update"). */
export const RESTART_THE_APP_LABEL = 'Restart the app';

/** Plain words for server trouble: the person cannot fix it, so say what happened. */
export const COULD_NOT_REACH_MYK9SHOW = 'We could not reach myK9Show.';

/** Tail of every "saved offline" sentence: where the change is and when it leaves. */
export const SENT_WHEN_ONLINE = 'will be sent when you are back online';

/**
 * Shown to a person on this device while offline, and by the offline toast. It reaches every role,
 * so it promises only what was saved here: exhibitor self check-in is online only (MYK9-3884).
 */
export const OFFLINE_SAVED_MESSAGE = `You're offline. Work saved on this device ${SENT_WHEN_ONLINE}. Checking in your own dog needs a signal.`;

/** The conflict toast (ReplicationSyncProvider) and the Verify blocked reason name the same buttons. */
export const CONFLICT_TOAST_TITLE = 'This was changed somewhere else at the same time';
export const CONFLICT_TOAST_DESCRIPTION =
  'Choose which change to keep. The other one is thrown away.';
export const CONFLICT_TAKE_REMOTE_LABEL = 'Keep the other change';
export const CONFLICT_KEEP_LOCAL_LABEL = 'Keep my change';
/** A choice refused because the row changed while the person chose (MYK9-2357). */
export const CONFLICT_CHANGED_WHILE_CHOOSING =
  'That changed again while you were choosing, so nothing was saved. Please choose again.';

/** Heading for a page that cannot open because the device is offline. */
export const OFFLINE_TITLE = "You're offline";

/** Shown when a page needs a part of the app this device has not downloaded yet and there is no signal (MYK9-2585). */
export const NOT_DOWNLOADED_YET_TITLE = 'This part of the app is not on this device yet';
export const NOT_DOWNLOADED_YET_DESCRIPTION =
  'Connect to the internet, restart the app and try again. After that it works without a signal.';
