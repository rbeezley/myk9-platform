import { describe, expect, it } from 'vitest';

import { createWizardTrialView } from '@/utils/wizardTrialNames';
import { createClassDataFromWizard, type WizardTrial } from '../showCreationWizardTransformers';
import type { NormalizedWizardClassSelection } from '../classConfigurationValidation';

const trial = (id: string, limits: Array<number | undefined>): WizardTrial => ({
  id,
  trialDate: '2026-06-01',
  eventNumber: id,
  classes: limits.map(limit => ({
    templateId: 't',
    customizations: { element: 'Buried', ...(limit === undefined ? {} : { maxEntries: limit }) },
  })),
});

const normalized = (trialId: string, sourceIndex: number) =>
  ({
    trialId,
    sourceIndex,
    className: `Class ${sourceIndex}`,
    templateId: 't',
    triple: { element: 'Buried', level: 'Novice', section: String(sourceIndex) },
  }) as NormalizedWizardClassSelection;

describe('createClassDataFromWizard entry limit (MYK9-3043)', () => {
  it("saves a Limits step limit as that class's own max entries, per trial; blank or 0 stays empty", () => {
    const classes = createClassDataFromWizard(
      [trial('wt1', [20, undefined, 0]), trial('wt2', [35])],
      { wt1: 'trial-1', wt2: 'trial-2' },
      {},
      'show-1',
      [],
      undefined,
      createWizardTrialView(
        [
          { id: 'wt1', trialDate: '2026-06-01', nameOverride: undefined },
          { id: 'wt2', trialDate: '2026-06-01', nameOverride: undefined },
        ],
        []
      ),
      [normalized('wt1', 0), normalized('wt1', 1), normalized('wt1', 2), normalized('wt2', 0)]
    );
    expect(classes.map(c => c.maxEntries)).toEqual([20, undefined, undefined, 35]);
  });
});
