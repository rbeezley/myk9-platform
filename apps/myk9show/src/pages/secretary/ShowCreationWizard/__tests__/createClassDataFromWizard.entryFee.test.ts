import { describe, expect, it } from 'vitest';

import { createWizardTrialView } from '@/utils/wizardTrialNames';
import { createClassDataFromWizard, type WizardTrial } from '../showCreationWizardTransformers';
import type { NormalizedWizardClassSelection } from '../classConfigurationValidation';

const trial: WizardTrial = {
  id: 'wt1',
  trialDate: '2026-06-01',
  eventNumber: '1',
  classes: [
    { templateId: 't', customizations: { entryFee: 22.5 } },
    { templateId: 't', customizations: {} },
    { templateId: 't', customizations: { entryFee: 0 } },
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
});
