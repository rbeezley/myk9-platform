/**
 * MYK9-3506: each trial keeps its own class judges, "No Judge" clears one, and a judge removed
 * from the show leaves every class. Runs against the real wizard store.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { useWizardStore } from '@/store/wizardStore';
import { createWizardTrialView } from '@/utils/wizardTrialNames';
import { createMockTemplate } from '@/test/utils/mockData';
import { ClassSelectionStep } from '../ClassSelectionStep';

const base = createMockTemplate();
const template = {
  ...base,
  id: 'judge-template',
  classDefinitions: ['Novice', 'Advanced'].map((level, index) => ({
    ...base.classDefinitions[0],
    element: 'Container',
    level,
    section: '',
    className: `Container ${level}`,
    displayOrder: index + 1,
  })),
};

const h = vi.hoisted(() => ({ people: [] as unknown[] }));

vi.mock('@/hooks/useTemplates', () => ({
  useTemplates: () => ({ templates: [template], isLoading: false, isInitialized: true }),
}));
vi.mock('@/services/sportTemplateService', () => ({ prewarmClassRulesCache: vi.fn() }));
vi.mock('@/store/userStore', () => ({
  useUserStore: (selector: (s: unknown) => unknown) =>
    selector({ people: h.people, loadPeople: vi.fn() }),
}));

const person = (id: string) => ({
  id,
  firstName: id,
  lastName: 'Judge',
  judgeInfo: { judgeNumber: '1', qualifications: [{ organization: 'AKC', status: 'Active' }] },
});

const cls = (level: string, judgeId: string) => ({
  templateId: template.id,
  judgeId,
  customizations: {
    className: `Container ${level}`,
    element: 'Container',
    level,
    section: '',
    displayOrder: level === 'Novice' ? 1 : 2,
  },
});

const trial = (id: string, name: string, classes: ReturnType<typeof cls>[]) => ({
  id,
  nameOverride: name,
  trialDate: '2026-10-01',
  eventNumber: '',
  trialType: 'Scent Work',
  classes,
});

function seed(judgeIds: string[], trials: ReturnType<typeof trial>[]) {
  h.people = judgeIds.map(person);
  useWizardStore.getState().resetWizard();
  useWizardStore.setState(state => ({
    show: { ...state.show, organization: 'AKC', judgeIds },
    judgeDetails: Object.fromEntries(
      judgeIds.map(id => [id, { name: `${id} Judge`, email: '', phone: '' }])
    ),
    trials,
  }));
}

function renderStep() {
  const trials = useWizardStore.getState().trials;
  return render(<ClassSelectionStep trialView={createWizardTrialView(trials, [])} />);
}

const judgesOf = (trialIndex: number) =>
  useWizardStore.getState().trials[trialIndex]!.classes.map(c => c.judgeId);

const card = (className: string) =>
  screen.getByRole('checkbox', { name: new RegExp(`(Select|Deselect) ${className}$`) });

const picker = (className: string) => within(card(className)).getByRole('combobox');

async function choose(user: ReturnType<typeof render>['user'], trigger: HTMLElement, name: string) {
  await user.click(trigger);
  await user.click(await screen.findByRole('option', { name }));
}

const both = (judgeId: string) => [cls('Novice', judgeId), cls('Advanced', judgeId)];

describe('ClassSelectionStep class judges per trial (MYK9-3506)', () => {
  beforeEach(() => {
    seed(
      ['Ann', 'Bea'],
      [trial('t1', 'Saturday', both('Ann')), trial('t2', 'Sunday', both('Ann'))]
    );
  });

  it('holds a different judge for the same class in each trial', async () => {
    const { user } = renderStep();

    await user.click(screen.getByRole('tab', { name: /Sunday/ }));
    await choose(user, picker('Container Novice'), 'Bea Judge');

    expect(judgesOf(0)).toEqual(['Ann', 'Ann']);
    expect(judgesOf(1)).toEqual(['Bea', 'Ann']);

    await user.click(screen.getByRole('tab', { name: /Saturday/ }));
    expect(picker('Container Novice')).toHaveTextContent('Ann Judge');

    await choose(user, picker('Container Advanced'), 'Bea Judge');
    expect(judgesOf(0)).toEqual(['Ann', 'Bea']);
    expect(judgesOf(1)).toEqual(['Bea', 'Ann']);
  });

  it('clears a class judge with No Judge', async () => {
    const { user } = renderStep();

    await choose(user, picker('Container Novice'), 'No Judge');

    expect(judgesOf(0)).toEqual([undefined, 'Ann']);
    expect(picker('Container Novice')).toHaveTextContent('No Judge');
  });

  it('keeps No Judge when the show has only one judge', async () => {
    seed(['Ann'], [trial('t1', 'Saturday', both('Ann'))]);
    const { user } = renderStep();

    await choose(user, picker('Container Novice'), 'No Judge');

    expect(judgesOf(0)).toEqual([undefined, 'Ann']);
  });

  it('remembers a class judge when the class is cleared and picked again', async () => {
    const { user } = renderStep();
    await choose(user, picker('Container Novice'), 'Bea Judge');

    await user.click(card('Container Novice'));
    await user.click(card('Container Novice'));

    const novice = useWizardStore
      .getState()
      .trials[0]!.classes.find(c => c.customizations.className === 'Container Novice');
    expect(novice?.judgeId).toBe('Bea');
    expect(judgesOf(1)).toEqual(['Ann', 'Ann']);
  });

  it('takes a removed judge off every class in every trial', () => {
    seed(
      ['Ann', 'Bea'],
      [
        trial('t1', 'Saturday', [cls('Novice', 'Ann'), cls('Advanced', 'Bea')]),
        trial('t2', 'Sunday', [cls('Novice', 'Bea'), cls('Advanced', 'Ann')]),
      ]
    );

    useWizardStore.getState().removeJudgeFromShow('Bea');

    expect(judgesOf(0)).toEqual(['Ann', undefined]);
    expect(judgesOf(1)).toEqual([undefined, 'Ann']);
  });
});
