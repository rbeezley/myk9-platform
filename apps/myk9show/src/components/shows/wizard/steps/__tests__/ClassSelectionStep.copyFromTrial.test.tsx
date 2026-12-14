/**
 * MYK9-3044: "Copy from another trial" previews what it adds and removes, then picks the source
 * trial's classes through the step's own selection path, so each class keeps its one fee and
 * its judge, and the copied list is what later edits rebuild from.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { useWizardStore } from '@/store/wizardStore';
import { createWizardTrialView } from '@/utils/wizardTrialNames';
import { createMockTemplate } from '@/test/utils/mockData';
import { ClassSelectionStep } from '../ClassSelectionStep';

const template = createMockTemplate();
const [containerNovice, buriedNovice] = template.classDefinitions;

vi.mock('@/hooks/useTemplates', () => ({
  useTemplates: () => ({ templates: [template], isLoading: false, isInitialized: true }),
}));
vi.mock('@/services/sportTemplateService', () => ({ prewarmClassRulesCache: vi.fn() }));

const item = (definition: typeof containerNovice, extra: Record<string, unknown> = {}) => ({
  templateId: template.id,
  customizations: { ...definition, fieldOverrides: {}, ...extra },
  judgeId: 'judge-1',
});

function trialView() {
  return createWizardTrialView(
    useWizardStore.getState().trials.map(trial => ({
      id: trial.id,
      trialDate: trial.trialDate,
      nameOverride: trial.nameOverride,
    })),
    []
  );
}

beforeEach(() => {
  useWizardStore.getState().resetWizard();
  useWizardStore.setState(state => ({
    show: { ...state.show, organization: 'AKC', judgeIds: ['judge-1'], preEntryFee: 25 },
    judgeDetails: { 'judge-1': { name: 'Judge One', email: '', phone: '' } },
    judgeAssignments: {
      [containerNovice!.className]: 'judge-1',
      [buriedNovice!.className]: 'judge-1',
    },
    trials: [
      {
        id: 'trial-1',
        nameOverride: 'Saturday Trial',
        trialDate: '2026-10-03',
        eventNumber: '1',
        classes: [item(containerNovice!, { entryFee: 20 }), item(buriedNovice!)],
      },
      {
        id: 'trial-2',
        nameOverride: 'Sunday Trial',
        trialDate: '2026-10-04',
        eventNumber: '2',
        classes: [item(buriedNovice!)],
      },
    ],
  }));
});

describe('Copy from another trial', () => {
  it('shows what the copy changes, then copies the classes with their fee and judge', async () => {
    const step = render(
      <ClassSelectionStep trialView={trialView()} focusTrialId="trial-2" feeSetup />
    );

    await step.user.click(screen.getByRole('combobox', { name: 'Copy from another trial' }));
    await step.user.click(await screen.findByRole('option', { name: 'Saturday Trial' }));

    expect(screen.getByText(/Adds: Container Novice A\. Removes: none\./)).toBeInTheDocument();
    await step.user.click(screen.getByRole('button', { name: 'Copy' }));

    const copied = useWizardStore.getState().trials[1]!.classes;
    expect(copied.map(cls => cls.customizations.className)).toEqual([
      'Container Novice A',
      'Buried Advanced',
    ]);
    expect(copied.map(cls => cls.customizations.entryFee)).toEqual([20, undefined]);
    expect(copied.map(cls => cls.judgeId)).toEqual(['judge-1', 'judge-1']);
  });

  it('is not offered outside new-show setup', () => {
    render(<ClassSelectionStep trialView={trialView()} focusTrialId="trial-2" />);
    expect(screen.queryByRole('combobox', { name: 'Copy from another trial' })).toBeNull();
    expect(screen.queryByText('Entry fee per class')).toBeNull();
  });
});
