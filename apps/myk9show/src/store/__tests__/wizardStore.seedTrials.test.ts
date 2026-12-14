import { beforeEach, describe, expect, it } from 'vitest';
import { useWizardStore } from '../wizardStore';
import { MAX_SEEDED_SHOW_DAYS, showDays } from '../wizardStore.seedTrials';

const local = (y: number, m: number, d: number) => new Date(y, m - 1, d, 8).toISOString();
const store = () => useWizardStore.getState();
const days = () => store().trials.map(t => t.trialDate);

function setShowDates(start: [number, number, number], end: [number, number, number]) {
  store().updateShowData({ startDate: local(...start) });
  store().updateShowData({ endDate: local(...end) });
}

/** Basics, then Next to Trials, then Back to Basics as she would. */
function nextOffBasics() {
  store().setCurrentStep(1);
}
function backToBasics() {
  store().setCurrentStep(0);
}

describe('Trial 1 on every show day (MYK9-3046)', () => {
  beforeEach(() => {
    store().resetWizard();
  });

  it('adds one trial per day of a 3-day show with nothing to press', () => {
    setShowDates([2027, 3, 12], [2027, 3, 14]);
    nextOffBasics();

    expect(days()).toEqual(['2027-03-12', '2027-03-13', '2027-03-14']);
    expect(store().currentStep).toBe(1);
    expect(store().trialsMovedCount).toBe(0);
    for (const trial of store().trials) {
      expect(trial.nameOverride).toBeUndefined();
      expect(trial.classes).toEqual([]);
      expect(trial.trialType).toBe('Scent Work');
    }
    expect(new Set(store().trials.map(t => t.id)).size).toBe(3);
  });

  it('adds one trial for a one-day show', () => {
    setShowDates([2027, 3, 12], [2027, 3, 12]);
    nextOffBasics();

    expect(days()).toEqual(['2027-03-12']);
  });

  it('follows changed show dates while no trial was edited', () => {
    setShowDates([2027, 3, 12], [2027, 3, 14]);
    nextOffBasics();
    backToBasics();

    setShowDates([2027, 4, 2], [2027, 4, 3]);
    nextOffBasics();

    expect(days()).toEqual(['2027-04-02', '2027-04-03']);
    expect(store().trialsMovedCount).toBe(0);
  });

  it('keeps the same trials when the dates did not change', () => {
    setShowDates([2027, 3, 12], [2027, 3, 13]);
    nextOffBasics();
    const ids = store().trials.map(t => t.id);
    backToBasics();
    nextOffBasics();

    expect(store().trials.map(t => t.id)).toEqual(ids);
  });

  it('never replaces a trial she edited; the dates realign instead', () => {
    setShowDates([2027, 3, 12], [2027, 3, 13]);
    nextOffBasics();
    const [first, second] = store().trials;
    store().updateTrial(first!.id, { eventNumber: '2027123401' });
    backToBasics();

    setShowDates([2027, 4, 2], [2027, 4, 4]);
    nextOffBasics();

    expect(store().trials.map(t => t.id)).toEqual([first!.id, second!.id]);
    expect(store().trials[0]!.eventNumber).toBe('2027123401');
    expect(days()).toEqual(['2027-04-02', '2027-04-03']);
  });

  it('does not bring back a trial she removed from the middle', () => {
    setShowDates([2027, 3, 12], [2027, 3, 14]);
    nextOffBasics();
    store().removeTrial(store().trials[1]!.id);
    backToBasics();

    setShowDates([2027, 4, 2], [2027, 4, 4]);
    nextOffBasics();

    expect(store().trials).toHaveLength(2);
  });

  it('does not recreate a removed first, last or only trial on the way back through Basics', () => {
    setShowDates([2027, 3, 12], [2027, 3, 14]);
    nextOffBasics();
    store().removeTrial(store().trials[0]!.id);
    backToBasics();
    nextOffBasics();
    expect(days()).toEqual(['2027-03-13', '2027-03-14']);

    store().removeTrial(store().trials[1]!.id);
    backToBasics();
    nextOffBasics();
    expect(days()).toEqual(['2027-03-13']);

    store().removeTrial(store().trials[0]!.id);
    backToBasics();
    setShowDates([2027, 4, 2], [2027, 4, 3]);
    nextOffBasics();
    expect(store().trials).toEqual([]);
  });

  it('refreshes the trial type of unedited trials when the registry changes', () => {
    setShowDates([2027, 3, 12], [2027, 3, 13]);
    nextOffBasics();
    const akcType = store().trials[0]!.trialType;
    backToBasics();

    store().updateShowData({ organization: 'UKC' });
    nextOffBasics();

    const ukcType = store().trials.map(t => t.trialType);
    expect(ukcType).toEqual([ukcType[0], ukcType[0]]);
    expect(ukcType[0]).toBeDefined();
    expect(ukcType[0]).not.toBe(akcType);
    expect(days()).toEqual(['2027-03-12', '2027-03-13']);
  });

  it('never seeds a cloned draft, even one that brought no trials', () => {
    const generation = store().beginCloneHydration('source-1', 'Empty show');
    store().completeCloneHydration(generation, {
      sourceShowId: 'source-1',
      sourceShowName: 'Empty show',
      show: { name: 'Empty show', organization: 'AKC' },
      judgeDetails: {},
      trials: [],
    });
    setShowDates([2027, 3, 12], [2027, 3, 13]);
    nextOffBasics();

    expect(store().trials).toEqual([]);
  });

  it('starts seeding again after the wizard is reset', () => {
    useWizardStore.setState({ seededTrialIds: [] });
    store().resetWizard();
    setShowDates([2027, 3, 12], [2027, 3, 12]);
    nextOffBasics();

    expect(days()).toEqual(['2027-03-12']);
  });

  it('leaves trials she added herself alone', () => {
    setShowDates([2027, 3, 12], [2027, 3, 12]);
    nextOffBasics();
    store().addTrial({ trialDate: '2027-03-12', eventNumber: '', classes: [] });
    backToBasics();

    setShowDates([2027, 3, 12], [2027, 3, 13]);
    nextOffBasics();

    expect(days()).toEqual(['2027-03-12', '2027-03-12']);
  });

  it('adds nothing without show dates', () => {
    nextOffBasics();

    expect(store().trials).toEqual([]);
  });

  it('adds nothing in edit modes (Add trials / Add classes)', () => {
    useWizardStore.setState({ editBaselineJudgeIds: [] });
    setShowDates([2027, 3, 12], [2027, 3, 14]);
    nextOffBasics();

    expect(store().trials).toEqual([]);
  });

  it(`adds nothing for a range over ${MAX_SEEDED_SHOW_DAYS} days`, () => {
    setShowDates([2027, 3, 1], [2027, 3, 1 + MAX_SEEDED_SHOW_DAYS]);
    nextOffBasics();

    expect(store().trials).toEqual([]);
  });
});

describe('showDays', () => {
  it('lists every day from start to end', () => {
    expect(showDays(local(2027, 2, 27), local(2027, 3, 1))).toEqual([
      '2027-02-27',
      '2027-02-28',
      '2027-03-01',
    ]);
  });

  it('treats a missing end as a one-day show and an inverted range as unusable', () => {
    expect(showDays(local(2027, 3, 12), '')).toEqual(['2027-03-12']);
    expect(showDays(local(2027, 3, 12), local(2027, 3, 11))).toEqual([]);
  });
});
