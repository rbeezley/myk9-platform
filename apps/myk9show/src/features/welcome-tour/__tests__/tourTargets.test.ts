import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildShowManagementTabDefs } from '@/pages/ShowDetailsPage.tabDefs';
import { TOUR_STEPS, TOUR_TARGETS } from '../tourSteps';

const source = (file: string) => readFileSync(path.resolve(__dirname, '../../..', file), 'utf8');

/** Where each mark that is not a show tab is set on the real page. */
const MARKED_IN: Record<string, string> = {
  [TOUR_TARGETS.schedule]: 'features/show-map/cockpit/SecretaryCockpitSchedule.tsx',
  [TOUR_TARGETS.showTools]: 'components/layout/HeaderActions.tsx',
  [TOUR_TARGETS.help]: 'components/layout/AppHeader.tsx',
};

// A screen change that drops a target would leave the tour pointing at nothing (MYK9-3590).
describe('welcome tour targets', () => {
  const tabMarks = buildShowManagementTabDefs().map(tab => tab.tourId);
  const marks = [...new Set([390, 1366].flatMap(w => TOUR_STEPS.flatMap(s => s.targets(w))))];

  it.each(marks)('%s is still on the page', mark => {
    if (tabMarks.includes(mark)) return;
    const file = MARKED_IN[mark];
    expect(file, `${mark} is neither a show tab nor listed in MARKED_IN`).toBeDefined();
    expect(source(file!)).toContain(`data-tour="${mark}"`);
  });

  it('the show tabs carry their marks into the DOM attribute', () => {
    expect(source('components/common/PrimaryTabs.tsx')).toContain("'data-tour': tab.tourId");
  });
});
