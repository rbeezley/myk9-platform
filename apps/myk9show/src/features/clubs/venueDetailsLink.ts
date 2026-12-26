/** MYK9-3484: the club page opens Edit club on its saved venues when `?edit=venues` is present. */
export const VENUE_EDIT_PARAM = 'edit';
export const VENUE_EDIT_VALUE = 'venues';

export function clubVenueDetailsPath(clubId: string): string {
  return `/clubs/${clubId}?${VENUE_EDIT_PARAM}=${VENUE_EDIT_VALUE}`;
}
