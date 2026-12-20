/**
 * UnifiedAppLayout — root layout with adaptive sidebar navigation.
 *
 * Replaces the per-role layout wrappers (JudgeLayout, ExhibitorLayout,
 * SecretaryLayout, AdminLayout) with a single layout that adapts its
 * sidebar sections based on the user's roles.
 *
 * Scoring routes render OUTSIDE this layout (full-screen, no sidebar).
 */

import React, { useCallback, useEffect, useMemo } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { isVenueDisplayPath } from '@/utils/venueDisplayRoutes';
import { SidebarLayout } from '@/components/layout/SidebarLayout';
import { RoleSidebar } from '@/components/layout/sidebar';
import { useSidebarLayoutState } from '@/hooks/useSidebarLayoutState';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useAuthContext } from '@/hooks/useAuthContext';
import { UserRole } from '@/types/auth-types';
import { useClubStore } from '@/store/clubStore';
import { useRegisterAppShellMobileNav } from './useAppShellMobileNav';
import { buildUnifiedSidebarConfig } from './sidebar/unifiedSidebarConfig';
import { useWaitingClubs } from '@/pages/admin/useWaitingClubs';
import { useCurrentShow } from './sidebar/useCurrentShow';
import { useRememberBrowseList } from './sidebar/useRememberBrowseList';
import type { ClubContext } from './sidebar/unifiedSidebarConfig';
import { useCurrentValidatedClubContext } from '@/hooks/useValidatedClubContext';

// Desktop shows the labeled icon rail; below `md` the same config opens as the
// full-width drawer (docs/plan-sidebar-browse-pane.md, phase 1).
// INTENT: the rail is 6rem (96px at the default text size), not a pixel width, so it grows with
// the reader's text size and labels such as My Payments and Ringside stay whole at 150% and 200%
// text instead of clipping or splitting mid-word (MYK9-3297). Its labels, icons and padding are
// rem too, so the rail scales as one piece.
const RAIL_WIDTH = '6rem';
const DRAWER_WIDTH_PX = 240;

export const UnifiedAppLayout: React.FC = () => {
  const { user, getUserRoles, firstName } = useAuthContext();
  const { pathname } = useLocation();
  const roles = getUserRoles();
  const ensureClubsReady = useClubStore(s => s.ensureClubsReady);
  const validatedClubContext = useCurrentValidatedClubContext();

  useEffect(() => {
    void ensureClubsReady();
  }, [ensureClubsReady]);

  const clubContext = useMemo<ClubContext | undefined>(() => {
    if (validatedClubContext.status !== 'ready') return undefined;
    return {
      clubId: validatedClubContext.clubId,
      clubName: validatedClubContext.clubName,
    };
  }, [validatedClubContext]);
  const { currentShow, openedShow } = useCurrentShow();
  // MYK9-2529: the Admin menu's Onboarding count is the length of Onboarding's own list.
  const isSiteAdmin = roles.includes(UserRole.SITE_ADMIN);
  const { count: clubsWaiting } = useWaitingClubs({ enabled: isSiteAdmin });
  const sidebarConfig = useMemo(
    () =>
      buildUnifiedSidebarConfig(
        roles,
        clubContext,
        firstName,
        { currentShow, openedShow },
        { clubsWaiting }
      ),
    [roles, clubContext, firstName, currentShow, openedShow, clubsWaiting]
  );
  useRememberBrowseList(sidebarConfig);
  const { mobileOpen, setMobileOpen } = useSidebarLayoutState();
  const isDesktop = useMediaQuery('(min-width: 768px)');
  const openMobileNav = useCallback(() => setMobileOpen(true), [setMobileOpen]);
  useRegisterAppShellMobileNav(openMobileNav, mobileOpen);

  // Guest users see content without sidebar. So does a venue display (the
  // /tv board): the sidebar names the signed-in person (MYK9-3303).
  if (!user || isVenueDisplayPath(pathname)) {
    return <Outlet />;
  }

  return (
    <SidebarLayout
      sidebar={<RoleSidebar config={sidebarConfig} variant={isDesktop ? 'rail' : 'drawer'} />}
      sidebarWidth={isDesktop ? RAIL_WIDTH : DRAWER_WIDTH_PX}
      mobileMenuLabel="Navigation"
      showMobileMenuButton={false}
      mobileOpen={mobileOpen}
      onMobileOpenChange={setMobileOpen}
    >
      <Outlet />
    </SidebarLayout>
  );
};

export default UnifiedAppLayout;
