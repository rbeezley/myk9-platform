import { describe, expect, it, vi } from 'vitest';
import { fromPartial } from '@total-typescript/shoehorn';
import { fireEvent, render, screen } from '@/test/utils/testUtils';

import { ClassChecklistSection } from './ClassChecklistSection';
import { SHOW_MAP_WRAP_UP_STATUS } from '../showMapTypes';
import type { SecretaryCockpitClass, SecretaryCockpitPaperwork } from './secretaryCockpitTypes';

vi.mock('./FocusedClassResults', () => ({
  FocusedClassResults: () => <div data-testid="focused-class-results" />,
}));
// The panel's own body reads report data; what matters here is the label Show Desk hands it.
vi.mock('./ClassPrintPanel', () => ({
  ClassPrintPanel: ({ open, classLabel }: { open: boolean; classLabel: string }) =>
    open ? <p data-testid="print-panel-subtitle">{classLabel}</p> : null,
}));

const printable = (reportId: string, label: string): SecretaryCockpitPaperwork => ({
  reportId,
  label,
  state: 'unconfirmed',
  printHref: `/print/${reportId}`,
  confirmation: {
    scope: { kind: 'show', showId: 'show-1' },
    coverage: {},
    fingerprint: 'f',
  },
});
const paperwork = [
  printable('check-in-sheet', 'Check-in sheet'),
  printable('scoresheet', 'Score sheets'),
  printable('results-sheet', 'Results'),
  printable('result-labels', 'Result labels'),
];

const section = (sourceClass: SecretaryCockpitClass, classLabel: string) => (
  <ClassChecklistSection
    showId="show-1"
    sourceClass={sourceClass}
    paperwork={paperwork}
    timeZone="America/New_York"
    onCommand={vi.fn()}
    printTrackingInUse
    canManageShow
    trialDate="2026-12-06"
    classLabel={classLabel}
  />
);

describe('ClassChecklistSection on Show Desk (MYK9-2693)', () => {
  it('titles the print panel with the class label, section included', () => {
    const source = fromPartial<SecretaryCockpitClass>({
      id: 'c1',
      trialId: 't1',
      name: 'Container Novice',
      lifecycle: 'not-started',
      entryCount: 3,
      scoredCount: 0,
    });
    render(section(source, 'Container Novice A'));
    fireEvent.click(screen.getByRole('button', { name: 'Show steps' }));
    fireEvent.click(
      screen.getByRole('button', { name: /^Preliminary results, .*Open print preview/ })
    );
    expect(screen.getByTestId('print-panel-subtitle')).toHaveTextContent(/^Container Novice A$/);
  });

  it.each(['complete', 'not-started'] as const)(
    'offers no steps and no "Next" for a %s class with no dogs (plan D10 case a)',
    lifecycle => {
      const source = fromPartial<SecretaryCockpitClass>({
        id: 'c2',
        trialId: 't1',
        name: 'Container Novice',
        lifecycle,
        entryCount: 0,
        scoredCount: 0,
        runListCount: 0,
        ...(lifecycle === 'complete'
          ? { wrapUpStatus: SHOW_MAP_WRAP_UP_STATUS.CLASS_READY_FOR_WRAP_UP }
          : {}),
        registryId: 'AKC',
      });
      render(section(source, 'Container Novice B'));
      expect(screen.getByTestId('class-checklist-summary')).toHaveTextContent('all 1 done');
      expect(screen.getByTestId('class-checklist-summary')).not.toHaveTextContent('Next:');
      expect(screen.queryByRole('button', { name: /Set start time/ })).toBeNull();
      expect(screen.queryByText('Preliminary results')).toBeNull();
      expect(screen.queryByText('Result labels')).toBeNull();
    }
  );
});
