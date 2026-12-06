import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { render } from '@/test/utils/testUtils';
import { FocusedClassSettings } from './FocusedClassSettings';
import { ShowDayHarness, harnessSettings } from './__tests__/showDayHarness';

vi.mock('./FocusedClassJudge', () => ({
  FocusedClassJudge: () => <div>live judge picker</div>,
}));
vi.mock('./SubstituteJudgeEmailOffer', () => ({
  SubstituteJudgeEmailOffer: () => <div>substitute email offer</div>,
}));
vi.mock('./FocusedClassScoringControls', () => ({
  FocusedClassJudgeScoring: () => <div>judge scoring choice</div>,
  FocusedClassScoringField: () => <div>class scoring</div>,
}));
vi.mock('./FocusedClassStewards', () => ({ FocusedClassStewards: () => <div>stewards</div> }));

const settings = harnessSettings({
  focused: {
    name: 'Exterior Excellent',
    lifecycle: { evidence: 'recorded', value: 'in-progress' },
    progress: { evidence: 'computed', value: { completed: 1, total: 4 } },
  } as never,
  source: {
    lifecycle: 'in-progress',
    judgeId: 'judge-1',
    judgeName: 'Jane Judge',
  },
});

const renderSettings = (showJudge: boolean) =>
  render(
    <ShowDayHarness settings={settings}>
      {draft => (
        <FocusedClassSettings
          showId="show-1"
          focused={settings.focused}
          sourceClass={settings.sourceClass}
          timeZone="America/Chicago"
          judges={settings.judges}
          showJudge={showJudge}
          draft={draft}
        />
      )}
    </ShowDayHarness>
  );

describe('FocusedClassSettings once the class has started (MYK9-2379)', () => {
  it('drops only the live judge picker, and keeps the substitute email offer and the judge scoring choice', () => {
    renderSettings(false);

    expect(screen.queryByText('live judge picker')).not.toBeInTheDocument();
    expect(screen.getByText('substitute email offer')).toBeInTheDocument();
    expect(screen.getByText('judge scoring choice')).toBeInTheDocument();
  });

  it('before the class starts, the picker is there and the actions are not repeated', () => {
    renderSettings(true);

    expect(screen.getByText('live judge picker')).toBeInTheDocument();
    expect(screen.getAllByText('judge scoring choice')).toHaveLength(1);
  });
});
