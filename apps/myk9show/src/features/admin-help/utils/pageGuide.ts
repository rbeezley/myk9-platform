import { matchPath } from 'react-router-dom';
import { helpSectionUrl } from '@/lib/help';
import { PAGE_GUIDE_SECTIONS } from '../data/pageGuideSections';

/** Patterns with more literal segments win, so `/shows/:id` never claims `/shows/:id/register`. */
const PATTERNS = Object.keys(PAGE_GUIDE_SECTIONS).sort(
  (a, b) => b.split('/').length - a.split('/').length || a.localeCompare(b)
);

/** The help site link for the page at `pathname`, or null when no guide section answers it. */
export function pageGuideUrl(pathname: string): string | null {
  const pattern = PATTERNS.find(candidate => matchPath({ path: candidate, end: true }, pathname));
  const section = pattern ? PAGE_GUIDE_SECTIONS[pattern] : null;
  return section ? helpSectionUrl(section) : null;
}
