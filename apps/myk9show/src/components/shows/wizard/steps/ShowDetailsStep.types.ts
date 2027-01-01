// The wizard offers only sanctioning bodies with a real rulebook config —
// picking a body the app can't run dead-ends at an empty class step
// (docs/audits/2026-07-01-show-creation-wizard-ux.md §4). The list is owned by
// the shared domain module `@/data/organizations` (the club onboarding lead
// form needs a *broader* list, so the two must not share one constant).
export { SHOW_ORGANIZATIONS as ORGANIZATIONS } from '@/data/organizations';
export type { OrganizationOption } from '@/data/organizations';

/** Which of the show-level steps to render (MYK9-3047; Start is MYK9-3040). */
export type ShowDetailsPart = 'start' | 'basics' | 'entries' | 'officials';

export interface ShowDetailsStepProps {
  className?: string;
  part: ShowDetailsPart;
  mode?: 'create' | 'clone' | 'add-trials' | 'add-classes';
  persistedOrganization?: string | undefined;
}

export interface ResolvedJudge {
  id: string;
  name: string;
  judgeNumber: string;
  /** Set when the number belongs to the show's registry, so the chip can say whose it is. */
  organization?: string;
}
