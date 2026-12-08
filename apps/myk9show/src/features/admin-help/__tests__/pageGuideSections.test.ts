// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { guideAnchors } from '@/test/utils/guideAnchors';
import { MANAGER_PAGE_GUIDE_SECTIONS, PAGE_GUIDE_SECTIONS } from '../data/pageGuideSections';
import { pageDirectory } from '../data/pageDirectory';
import { pageGuideUrl } from '../utils/pageGuide';

describe('page guide sections (MYK9-2396)', () => {
  it('gives every catalogued page a guide section or an explicit null, and no stray keys', () => {
    const catalogued = pageDirectory.map(entry => entry.path).sort();
    expect(Object.keys(PAGE_GUIDE_SECTIONS).sort()).toEqual(catalogued);
  });

  it('points every mapped page at a heading that exists in its guide', () => {
    const missing = [
      ...Object.entries(PAGE_GUIDE_SECTIONS),
      ...Object.entries(MANAGER_PAGE_GUIDE_SECTIONS),
    ]
      .filter(([, section]) => section && !guideAnchors(section.guide).includes(section.anchor))
      .map(([path, section]) => `${path}: ${section?.guide}#${section?.anchor}`);
    expect(missing).toEqual([]);
  });

  it('builds the help site link from a real URL, and none for a page without a section', () => {
    expect(pageGuideUrl('/shows/abc/entries')).toBe(
      'https://help.myk9show.com/guides/secretary-guide#4--approve-or-accept-online-entries'
    );
    expect(pageGuideUrl('/judge/dashboard')).toBe(
      'https://help.myk9show.com/guides/judge-steward-guide#find-your-class'
    );
    expect(pageGuideUrl('/admin/users')).toBeNull();
    expect(pageGuideUrl('/not-a-page')).toBeNull();
  });

  it('matches whole paths, so a show home never claims its sub-pages', () => {
    expect(pageGuideUrl('/shows/abc')).toContain('section-1--find-a-show');
    expect(pageGuideUrl('/shows/abc/register')).toContain('section-4--enter-a-show');
    expect(pageGuideUrl('/shows/abc/trials/t/classes/c')).toContain('section-6');
    expect(pageGuideUrl('/shows/abc/trials/t/classes/c/results')).toContain('section-8');
  });

  it('only overrides catalogued pages for managers', () => {
    expect(
      Object.keys(MANAGER_PAGE_GUIDE_SECTIONS).filter(p => !(p in PAGE_GUIDE_SECTIONS))
    ).toEqual([]);
  });

  it('sends managers to the secretary guide on the shared show pages, exhibitors to theirs', () => {
    expect(pageGuideUrl('/shows/abc', true)).toContain('/guides/secretary-guide#');
    expect(pageGuideUrl('/shows/abc', false)).toContain('/guides/exhibitor-guide#');
    expect(pageGuideUrl('/shows/abc/trials/t/classes/c', true)).toContain('secretary-guide');
    expect(pageGuideUrl('/shows/abc/trials/t/classes/c/results', true)).toContain(
      'secretary-guide#22'
    );
    expect(pageGuideUrl('/shows/abc/entries', false)).toContain('secretary-guide');
  });
});
