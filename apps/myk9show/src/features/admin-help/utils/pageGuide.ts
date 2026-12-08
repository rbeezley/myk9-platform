import { matchPath } from 'react-router-dom';
import { helpSectionUrl } from '@/lib/help';
import { MANAGER_PAGE_GUIDE_SECTIONS, PAGE_GUIDE_SECTIONS } from '../data/pageGuideSections';

/** Whole-path matching (`end: true`), so no two catalogued patterns can claim the same path. */
const PATTERNS = Object.keys(PAGE_GUIDE_SECTIONS);

/**
 * The help site link for the page at `pathname`, or null when no guide section answers it.
 * `isManager` is true for secretaries, club admins and site admins, who read a few shared pages
 * (show home, trial, class) as the Show Desk rather than as an exhibitor.
 */
export function pageGuideUrl(pathname: string, isManager = false): string | null {
  const pattern = PATTERNS.find(candidate => matchPath({ path: candidate, end: true }, pathname));
  if (!pattern) return null;
  const section =
    isManager && pattern in MANAGER_PAGE_GUIDE_SECTIONS
      ? MANAGER_PAGE_GUIDE_SECTIONS[pattern]
      : PAGE_GUIDE_SECTIONS[pattern];
  return section ? helpSectionUrl(section) : null;
}
