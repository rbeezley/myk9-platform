/**
 * The ONE switch for AKC Nationals (MYK9-2488).
 *
 * Owner decision 2026-11-26: Nationals runs once a year and may never use this
 * software, so every Nationals surface is hidden. Nothing was deleted: the
 * scoresheet, leaderboard, coin flip by points, `shows.is_nationals` and their
 * tests are all still here.
 *
 * The switch hides surfaces only (checkbox, leaderboard, menu entry). A show still flagged
 * in the database is still SCORED and RANKED as Nationals, because the database ranks by the
 * stored flag (`recalculate_class_placements`, `set_class_tie_order`): see
 * {@link showIsFlaggedNationals}. Scoring such a show under regular rules would leave the app
 * and the database disagreeing about placement.
 *
 * To bring Nationals back, set this to `true`. That restores, together:
 * - the "Nationals event" checkbox in show setup (the only way to flag a show);
 * - the Nationals scoresheet for a flagged AKC Scent Work show;
 * - the Nationals Leaderboard (Ringside menu, Results tab and its routes);
 * - ranking ties by points on a flagged show's Results tab.
 */
export const AKC_NATIONALS_ENABLED: boolean = false;

export function isAkcNationalsEnabled(): boolean {
  return AKC_NATIONALS_ENABLED;
}

/**
 * The show's stored Nationals flag, regardless of the switch. Scoring, ranking and ties read
 * this, because the database ranks by the same flag.
 */
export function showIsFlaggedNationals(
  show: { isNationals?: boolean | null | undefined } | null | undefined
): boolean {
  return show?.isNationals === true;
}

/**
 * Whether this show gets the Nationals surfaces. Every read of a show's flag
 * for a hideable surface (leaderboard, menu entry) goes through here, so a flagged show shows
 * none of them while the switch is off. Scoring and ranking use {@link showIsFlaggedNationals}.
 */
export function showIsNationals(
  show: { isNationals?: boolean | null | undefined } | null | undefined
): boolean {
  return isAkcNationalsEnabled() && show?.isNationals === true;
}
