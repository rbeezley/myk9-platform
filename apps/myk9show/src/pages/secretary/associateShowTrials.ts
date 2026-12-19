/** A show's own trials in schedule order: by their order number, then by date. */
export function associateShowTrials<
  T extends {
    showId?: string | undefined;
    order?: string | null | undefined;
    trialDate?: string | null | undefined;
  },
>(trials: readonly T[], showId: string | undefined): T[] {
  if (!showId) return [];
  return trials
    .filter(trial => trial.showId === showId)
    .sort((a, b) => {
      const orderA = a.order ? parseInt(a.order, 10) : Infinity;
      const orderB = b.order ? parseInt(b.order, 10) : Infinity;
      if (orderA !== orderB) return orderA - orderB;
      return (a.trialDate || '').localeCompare(b.trialDate || '');
    });
}
