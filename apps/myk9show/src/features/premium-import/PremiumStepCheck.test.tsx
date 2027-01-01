import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ReviewStepActions } from '@/components/shows/wizard/steps/ReviewStepActions';
import { useWizardStore } from '@/store/wizardStore';
import { render, screen, userEvent } from '@/test/utils/testUtils';
import { PremiumStepCheck } from './PremiumStepCheck';
import type { PremiumImport } from './types';

const record: PremiumImport = {
  fileName: 'premium.pdf',
  filled: [
    {
      key: 'preEntryFee',
      label: 'Pre-entry fee',
      shown: '$28.00',
      quote: 'Entry fee $28',
      page: 3,
    },
  ],
  before: {
    show: useWizardStore.getState().show,
    trials: [],
    seededTrialIds: null,
    suggestedShowName: null,
  },
  feeNotes: [],
  judges: [],
  officials: [],
  classEvidence: {},
  repeatedClasses: [],
  unmatchedClasses: [],
  notes: [],
  needs: ['fees'],
  confirmed: [],
};

describe('premium review', () => {
  beforeEach(() => {
    useWizardStore.getState().resetWizard();
    useWizardStore.getState().updateShowData({ preEntryFee: 30 });
    useWizardStore.setState({ premiumImport: record });
  });

  it('keeps Create off until the imported fees are confirmed', async () => {
    const user = userEvent.setup();
    render(
      <>
        <PremiumStepCheck step="fees" />
        <ReviewStepActions
          errorCount={0}
          showName="Show"
          trialCount={1}
          totalClasses={1}
          totalJudges={0}
          classesWithJudges={0}
          isLoading={false}
          submitLabel="Create show"
          onCreateShow={vi.fn()}
        />
      </>
    );
    // The value she corrected, not the one first read.
    expect(
      screen.getByText(/now \$30\.00\. The premium read "Entry fee \$28"/)
    ).toBeInTheDocument();
    expect(screen.queryByText('Show Configuration Complete')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create show' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Yes, these fees are right' }));

    expect(screen.getByRole('button', { name: 'Create show' })).toBeEnabled();
  });
});
