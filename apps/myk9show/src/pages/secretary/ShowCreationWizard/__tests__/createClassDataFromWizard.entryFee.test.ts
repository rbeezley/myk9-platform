import { describe, expect, it } from 'vitest';

import { createWizardTrialView } from '@/utils/wizardTrialNames';
import { createClassDataFromWizard, type WizardTrial } from '../showCreationWizardTransformers';
import type { NormalizedWizardClassSelection } from '../classConfigurationValidation';

const trial: WizardTrial = {
  id: 'wt1',
  trialDate: '2026-06-01',
  eventNumber: '1',
  classes: [
    { templateId: 't', customizations: { element: 'Container', entryFee: 22.5 } },
    { templateId: 't', customizations: { element: 'Interior' } },
    { templateId: 't', customizations: { element: 'Exterior', entryFee: 0 } },
  ],
};

const normalized = (sourceIndex: number) =>
  ({
    trialId: 'wt1',
    sourceIndex,
    className: `Class ${sourceIndex}`,
    templateId: 't',
    triple: { element: 'Container', level: 'Novice', section: String(sourceIndex) },
  }) as NormalizedWizardClassSelection;

describe('createClassDataFromWizard entry fee (MYK9-3044)', () => {
  it('saves the fee grid fee as the class own fee; blank or 0 stays empty (show fee)', () => {
    const classes = createClassDataFromWizard(
      [trial],
      { wt1: 'trial-uuid' },
      {},
      'show-1',
      [],
      undefined,
      createWizardTrialView([{ id: 'wt1', trialDate: '2026-06-01', nameOverride: undefined }], []),
      [normalized(0), normalized(1), normalized(2)]
    );
    expect(classes.map(c => c.entryFee)).toEqual([22.5, undefined, undefined]);
  });

  it('saves the one fee per class when the trials disagree (cloned show)', () => {
    const t2: WizardTrial = {
      id: 'wt2',
      trialDate: '2026-06-02',
      eventNumber: '2',
      classes: [{ templateId: 't', customizations: { element: 'Container', entryFee: 30 } }],
    };
    const classes = createClassDataFromWizard(
      [trial, t2],
      { wt1: 'trial-1', wt2: 'trial-2' },
      {},
      'show-1',
      [],
      undefined,
      createWizardTrialView(
        [
          { id: 'wt1', trialDate: '2026-06-01', nameOverride: undefined },
          { id: 'wt2', trialDate: '2026-06-02', nameOverride: undefined },
        ],
        []
      ),
      [normalized(0), normalized(1), normalized(2), { ...normalized(0), trialId: 'wt2' }]
    );
    expect(classes.map(c => c.entryFee)).toEqual([22.5, undefined, undefined, 22.5]);
  });
});
