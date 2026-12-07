import type { ShowManagementSectionPath, ShowTabAudience } from './showManagementSections';

/**
 * Who a show section's route admits, decided by the VIEWER first and the path
 * second (`docs/plan-one-show-page.md`, phase 1a). The path only matters for the
 * one public carve-out: a signed-out visitor on `/shows/:id/results` keeps the
 * public results page (owner, 2026-12-05). Every other section sends a visitor
 * it does not admit to the show's front page, which is the styled landing for
 * a signed-out or non-admitted visitor.
 */
export interface ShowSectionViewer {
  signedIn: boolean;
  /** May manage THIS show (`useShowManageScope`). */
  canManage: boolean;
  /** Has entries, entry history or ringside staff access for this show. */
  exhibitorAdmitted: boolean;
}

export type ShowSectionAdmission = 'admit' | 'public-results' | 'front-page';

export function resolveShowSectionAdmission(input: {
  section: ShowManagementSectionPath;
  audience: ShowTabAudience;
  viewer: ShowSectionViewer;
}): ShowSectionAdmission {
  const { section, audience, viewer } = input;
  if (!viewer.signedIn) return section === 'results' ? 'public-results' : 'front-page';
  if (audience === 'manager' && viewer.canManage) return 'admit';
  if (audience === 'exhibitor' && (viewer.canManage || viewer.exhibitorAdmitted)) return 'admit';
  return 'front-page';
}
