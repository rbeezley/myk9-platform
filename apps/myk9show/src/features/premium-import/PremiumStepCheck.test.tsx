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
      value: 28,
      shown: '$28.00',
      quote: 'Entry fee $28',
      page: 3,
    },
  ],
  previousOrganization: 'AKC',
  feeNotes: [],
  judges: [],
  officials: [],
  addedClassCount: 0,
  unmatchedClasses: [],
  trialSnapshots: {},
  notes: [],
  needs: ['fees'],
  confirmed: [],
};

describe('premium review', () => {
  beforeEach(() => {
    useWizardStore.getState().resetWizard();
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
    expect(screen.getByText(/Read as "Entry fee \$28"/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create show' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Yes, these fees are right' }));

    expect(screen.getByRole('button', { name: 'Create show' })).toBeEnabled();
  });
});
