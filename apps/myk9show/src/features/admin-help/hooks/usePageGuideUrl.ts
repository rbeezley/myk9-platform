import { useLocation } from 'react-router-dom';
import { useAuthContext } from '@/hooks/useAuthContext';
import { UserRole } from '@/types/auth-types';
import { pageGuideUrl } from '../utils/pageGuide';

/** The guide link for the page on screen, chosen for the viewer's role (MYK9-2396). */
export function usePageGuideUrl(): string | null {
  const { pathname } = useLocation();
  const { hasRole } = useAuthContext();
  const isManager =
    hasRole(UserRole.SECRETARY) || hasRole(UserRole.CLUB_ADMIN) || hasRole(UserRole.SITE_ADMIN);
  return pageGuideUrl(pathname, isManager);
}
