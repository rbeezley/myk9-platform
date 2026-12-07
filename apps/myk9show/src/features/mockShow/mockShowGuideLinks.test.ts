// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { HelpGuideSlug } from '@/lib/help';
import { MOCK_SHOW_GUIDE_SECTIONS, guideUrlForStep } from './mockShowGuideLinks';
import { MOCK_SHOW_TASKS } from './mockShowSheet';

const GUIDE_FILES: Record<HelpGuideSlug, string> = {
  'secretary-guide': 'secretary-guide.md',
  'exhibitor-guide': 'exhibitor-guide.md',
  'club-admin-guide': 'club-admin-guide.md',
  'judge-steward-guide': 'judge-steward-quickstart.md',
};

/** The help site's heading slug (GitHub style): lower case, punctuation dropped, spaces to hyphens. */
const slugOf = (heading: string) =>
  heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M} _-]/gu, '')
    .replace(/ /g, '-');

const anchorsOf = (guide: HelpGuideSlug) => {
  const markdown = readFileSync(
    resolve(import.meta.dirname, '../../../../../docs/user-guides', GUIDE_FILES[guide]),
    'utf8'
  );
  const anchors: string[] = [];
  let inFence = false;
  for (const line of markdown.split('\n')) {
    if (line.startsWith('```')) inFence = !inFence;
    const heading = inFence ? null : /^#{1,6}\s+(.+?)\s*$/.exec(line);
    if (heading) anchors.push(slugOf(heading[1]));
  }
  return anchors;
};

describe('mock show guide links', () => {
  it('points every mapped step at a heading that exists in its guide', () => {
    const missing = Object.entries(MOCK_SHOW_GUIDE_SECTIONS)
      .filter(([, { guide, anchor }]) => !anchorsOf(guide).includes(anchor))
      .map(([stepId, { guide, anchor }]) => `${stepId}: ${guide}#${anchor}`);
    expect(missing).toEqual([]);
  });

  it('maps only steps that are in the script', () => {
    const stepIds = new Set(MOCK_SHOW_TASKS.flatMap(task => task.steps.map(step => step.id)));
    const unknown = Object.keys(MOCK_SHOW_GUIDE_SECTIONS).filter(id => !stepIds.has(id));
    expect(unknown).toEqual([]);
  });

  it('builds the help site address, and none for a step without a guide section', () => {
    expect(guideUrlForStep('8.6')).toBe(
      'https://help.myk9show.com/guides/judge-steward-guide#score-a-dog'
    );
    expect(guideUrlForStep('1.6')).toBeNull();
  });
});
