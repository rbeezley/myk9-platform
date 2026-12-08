import { useLocation } from 'react-router-dom';
import { useIsPageManagerView } from '../pageManagerView';
import { pageGuideUrl } from '../utils/pageGuide';

/** The guide link for the page on screen, chosen for the view that page is showing (MYK9-2396). */
export function usePageGuideUrl(): string | null {
  const { pathname } = useLocation();
  return pageGuideUrl(pathname, useIsPageManagerView());
}
