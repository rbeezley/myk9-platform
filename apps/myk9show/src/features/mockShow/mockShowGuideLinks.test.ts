// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { guideAnchors } from '@/test/utils/guideAnchors';
import { MOCK_SHOW_GUIDE_SECTIONS, guideUrlForStep } from './mockShowGuideLinks';
import { MOCK_SHOW_TASKS } from './mockShowSheet';

describe('mock show guide links', () => {
  it('points every mapped step at a heading that exists in its guide', () => {
    const missing = Object.entries(MOCK_SHOW_GUIDE_SECTIONS)
      .filter(([, { guide, anchor }]) => !guideAnchors(guide).includes(anchor))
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
