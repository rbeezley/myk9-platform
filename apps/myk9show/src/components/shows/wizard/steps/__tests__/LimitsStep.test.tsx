/**
 * MYK9-3043: the Limits step writes a class limit to one trial only, a judge-day limit by judge
 * and day, refuses 0 beside the field, fills and copies with a preview and Undo, and Clear all
 * limits is undoable. Nothing on the step blocks Next.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { useWizardStore } from '@/store/wizardStore';
import type { WizardTrialView } from '@/utils/wizardTrialNames';
import LimitsStep from '../LimitsStep';
import { judgeDayKey } from '../wizardLimits';
import { getValidationIssuesForStep } from '@/pages/secretary/ShowCreationWizard/showCreationWizardValidation';
import { WIZARD_STEP } from '@/store/wizardSteps';

const cls = (element: string, level: string, section: string, judgeId = 'j1') => ({
  templateId: 'tpl',
  judgeId,
  customizations: { className: `${element} ${level}`, element, level, section },
});

const trialView = {
  effectiveNamesByTrialId: new Map([
    ['t1', 'Fri Trial 1'],
    ['t2', 'Sat Trial 2'],
  ]),
} as unknown as WizardTrialView;

const limitsOf = (index: number) =>
  useWizardStore.getState().trials[index]!.classes.map(c => c.customizations.maxEntries);

beforeEach(() => {
  useWizardStore.setState(state => ({
    ...state,
    judgeDayLimits: {},
    judgeDetails: { j1: { name: 'Heather Ferrier', email: '', phone: '' } },
    trials: [
      {
        id: 't1',
        trialDate: '2026-02-19',
        eventNumber: '1',
        classes: [
          cls('Buried', 'Novice', 'A'),
          cls('Buried', 'Novice', 'B'),
          cls('Detective', '', ''),
        ],
      },
      {
        id: 't2',
        trialDate: '2026-02-20',
        eventNumber: '2',
        classes: [cls('Buried', 'Novice', 'A'), cls('Buried', 'Novice', 'B')],
      },
    ],
  }));
});

describe('LimitsStep', () => {
  it('says nothing is set and offers no Clear all when empty', () => {
    render(<LimitsStep trialView={trialView} />);
    expect(screen.getByText('No limits set. You can add them later.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear all limits' })).not.toBeInTheDocument();
  });

  it('saves a class limit for that class in that trial only', () => {
    render(<LimitsStep trialView={trialView} />);
    const box = screen.getByLabelText('Entry limit for Buried Novice A, Fri Trial 1');
    fireEvent.change(box, { target: { value: '20' } });
    fireEvent.blur(box);
    expect(limitsOf(0)).toEqual([20, undefined, undefined]);
    expect(limitsOf(1)).toEqual([undefined, undefined]);
    expect(screen.getByText('0 judge limits and 1 class limit set.')).toBeInTheDocument();
  });

  it('refuses 0 beside the field and keeps the limit it had', () => {
    render(<LimitsStep trialView={trialView} />);
    const box = screen.getByLabelText('Entry limit for Detective, Fri Trial 1');
    fireEvent.change(box, { target: { value: '25' } });
    fireEvent.blur(box);
    fireEvent.change(box, { target: { value: '0' } });
    fireEvent.blur(box);
    expect(screen.getByText(/Enter a whole number of 1 or more.*Kept 25\./)).toBeInTheDocument();
    expect(limitsOf(0)![2]).toBe(25);
  });

  it('blocks Next while a refused limit is showing, and clears once it is fixed', () => {
    render(<LimitsStep trialView={trialView} />);
    const box = screen.getByLabelText('Entry limit for Detective, Fri Trial 1');
    const issues = () => getValidationIssuesForStep(WIZARD_STEP.LIMITS, {} as never, [], trialView);
    fireEvent.change(box, { target: { value: '0' } });
    fireEvent.blur(box);
    expect(issues()).toHaveLength(1);
    expect(issues()[0]?.message).toMatch(/Enter a whole number of 1 or more/);
    fireEvent.change(box, { target: { value: '30' } });
    fireEvent.blur(box);
    expect(issues()).toHaveLength(0);
  });

  it('keeps a refusal after its box unmounts, and ends it on Clear all', () => {
    const { unmount } = render(<LimitsStep trialView={trialView} />);
    const box = screen.getByLabelText('Entry limit for Detective, Fri Trial 1');
    fireEvent.change(box, { target: { value: '0' } });
    fireEvent.blur(box);
    // The accordion unmounting the box (opening another trial) must not clear the refusal.
    expect(getValidationIssuesForStep(WIZARD_STEP.LIMITS, {} as never, [], trialView)).toHaveLength(
      1
    );
    unmount();
    // Leaving the step ends it.
    expect(getValidationIssuesForStep(WIZARD_STEP.LIMITS, {} as never, [], trialView)).toHaveLength(
      0
    );
  });

  it('saves a judge-day limit by judge and day', () => {
    render(<LimitsStep trialView={trialView} />);
    const box = screen.getByLabelText('Entry limit for Heather Ferrier on Fri Feb 20');
    fireEvent.change(box, { target: { value: '240' } });
    fireEvent.blur(box);
    expect(useWizardStore.getState().judgeDayLimits).toEqual({
      [judgeDayKey('j1', '2026-02-20')]: 240,
    });
  });

  it('warns, without blocking, when a class limit is above its judge limit', () => {
    useWizardStore.setState({ judgeDayLimits: { [judgeDayKey('j1', '2026-02-19')]: 15 } });
    render(<LimitsStep trialView={trialView} />);
    const box = screen.getByLabelText('Entry limit for Buried Novice A, Fri Trial 1');
    fireEvent.change(box, { target: { value: '20' } });
    fireEvent.blur(box);
    expect(
      screen.getByText(/daily limit of 15 will fill first\. You can keep 20\./)
    ).toBeInTheDocument();
    expect(limitsOf(0)![0]).toBe(20);
  });

  it('previews Fill, fills only empty limits, and Undo puts them back', () => {
    render(<LimitsStep trialView={trialView} />);
    const box = screen.getByLabelText('Entry limit for Buried Novice A, Fri Trial 1');
    fireEvent.change(box, { target: { value: '30' } });
    fireEvent.blur(box);
    fireEvent.change(screen.getByLabelText('Fill empty limits with'), { target: { value: '12' } });
    expect(
      screen.getByText(/Fill would set 4 empty limits to 12\. Existing limits stay\./)
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Fill' }));
    expect(limitsOf(0)).toEqual([30, 12, 12]);
    expect(limitsOf(1)).toEqual([12, 12]);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(limitsOf(0)).toEqual([30, undefined, undefined]);
    expect(limitsOf(1)).toEqual([undefined, undefined]);
  });

  it("copies the open trial's limits to matching classes in the other trials", () => {
    render(<LimitsStep trialView={trialView} />);
    const box = screen.getByLabelText('Entry limit for Buried Novice B, Fri Trial 1');
    fireEvent.change(box, { target: { value: '18' } });
    fireEvent.blur(box);
    fireEvent.click(screen.getByRole('button', { name: 'Copy these limits to the other trials' }));
    expect(limitsOf(1)).toEqual([undefined, 18]);
  });

  it('Clear all limits removes class and judge limits, and Undo restores both', () => {
    useWizardStore.setState({ judgeDayLimits: { [judgeDayKey('j1', '2026-02-19')]: 120 } });
    render(<LimitsStep trialView={trialView} />);
    const box = screen.getByLabelText('Entry limit for Detective, Fri Trial 1');
    fireEvent.change(box, { target: { value: '25' } });
    fireEvent.blur(box);
    fireEvent.click(screen.getByRole('button', { name: 'Clear all limits' }));
    expect(limitsOf(0)).toEqual([undefined, undefined, undefined]);
    expect(useWizardStore.getState().judgeDayLimits).toEqual({});
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(limitsOf(0)![2]).toBe(25);
    expect(useWizardStore.getState().judgeDayLimits).toEqual({
      [judgeDayKey('j1', '2026-02-19')]: 120,
    });
  });

  it('warns against the default 125 when a judge day has no limit of its own', () => {
    render(<LimitsStep trialView={trialView} />);
    const box = screen.getByLabelText('Entry limit for Buried Novice A, Fri Trial 1');
    fireEvent.change(box, { target: { value: '200' } });
    fireEvent.blur(box);
    expect(
      screen.getByText(/daily default of 125 will fill first\. You can keep 200\./)
    ).toBeInTheDocument();
  });

  it('says a blank judge day uses the default, never "no limit", when a judge box is refused', () => {
    render(<LimitsStep trialView={trialView} />);
    const box = screen.getByLabelText('Entry limit for Heather Ferrier on Thu Feb 19');
    expect(box).toHaveAttribute('placeholder', '125 (default)');
    fireEvent.change(box, { target: { value: '0' } });
    fireEvent.blur(box);
    expect(
      screen.getByText(/leave empty to use the default of 125\. Kept the default\./)
    ).toBeInTheDocument();
  });

  it('Clear all drops an earlier Fill undo, leaving only the Clear all Undo', () => {
    useWizardStore.setState({ judgeDayLimits: { [judgeDayKey('j1', '2026-02-19')]: 120 } });
    render(<LimitsStep trialView={trialView} />);
    fireEvent.change(screen.getByLabelText('Fill empty limits with'), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Fill' }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear all limits' }));
    expect(screen.getAllByRole('button', { name: 'Undo' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(useWizardStore.getState().judgeDayLimits).toEqual({
      [judgeDayKey('j1', '2026-02-19')]: 120,
    });
  });
});
