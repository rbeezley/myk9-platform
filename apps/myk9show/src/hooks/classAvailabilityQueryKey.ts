/** The query key every read of a show's class availability nests under. */
export const classAvailabilityQueryKey = (showId: string | undefined) =>
  ['shows', showId, 'class-availability'] as const;
