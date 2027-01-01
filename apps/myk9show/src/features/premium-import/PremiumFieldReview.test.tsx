import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useWizardStore } from '@/store/wizardStore';
import { act, render, screen } from '@/test/utils/testUtils';
import { PremiumTag } from './PremiumFieldReview';
import { PremiumImportSummary } from './PremiumImportCard';
import type { PremiumImport } from './types';

vi.mock('@/config/features', async importOriginal => {
  const actual = await importOriginal<typeof import('@/config/features')>();
  return { ...actual, features: { ...actual.features, premiumImport: true } };
});

const record = (): PremiumImport => ({
  fileName: 'premium.pdf',
  filled: [
    {
      key: 'name',
      label: 'Show name',
      value: 'Spring Trial',
      quote: 'Spring Trial',
      page: 1,
    },
  ],
  before: {
    show: useWizardStore.getState().show,
    trials: [],
    seededTrialIds: null,
    suggestedShowName: null,
  },
  feeNotes: [],
  judges: [{ name: 'R. Alvarez', page: 1 }],
  officials: [],
  classEvidence: {},
  repeatedClasses: [],
  unmatchedClasses: [{ text: 'Handler Discrimination Master', page: 4 }],
  notes: [],
  needs: ['judges', 'classes'],
  confirmed: [],
});

describe('premium review on Basics', () => {
  beforeEach(() => {
    useWizardStore.getState().resetWizard();
    useWizardStore.getState().updateShowData({ name: 'Spring Trial' });
    useWizardStore.setState({ premiumImport: record() });
  });

  it('warns that an AI read it and names what needs attention', () => {
    render(<PremiumImportSummary />);

    expect(screen.getByText(/An AI read your premium, so it can be wrong/)).toBeInTheDocument();
    expect(
      screen.getByText('"Handler Discrimination Master" (page 4) was not matched.')
    ).toBeInTheDocument();
    expect(screen.getByText(/Judge "R. Alvarez" \(page 1\) was not found/)).toBeInTheDocument();
  });

  it('tags a filled field until she changes it', () => {
    render(<PremiumTag field="name" />);
    expect(screen.getByText('Needs review')).toBeInTheDocument();

    act(() => useWizardStore.getState().updateShowData({ name: 'Fall Trial' }));

    expect(screen.queryByText('Needs review')).not.toBeInTheDocument();
  });
});
