import { describe, expect, it } from 'vitest';
import { getReportById, getEnabledReports } from '@/lib/reports/reportRegistry';
import { reportRequiresOneTrial, resolveTrialChoice } from '../reportTrialChoice';

const trial = (id: string, registry_id: string) => ({
  id,
  name: id,
  trial_number: id,
  date: '2026-04-12',
  registry_id,
});
const two = [trial('t1', 'AKC'), trial('t2', 'AKC')];

describe('resolveTrialChoice (MYK9-3808)', () => {
  it('names every one-trial form', () => {
    expect(
      getEnabledReports()
        .filter(reportRequiresOneTrial)
        .map(report => report.id)
        .sort()
    ).toEqual([
      'asca-scent-detection-entry-form',
      'asca-scent-detection-post-event-evaluation',
      'asca-scent-detection-score-sheet',
      'asca-scent-detection-trial-report',
      'asca-scent-detection-trial-roster',
      'ukc-nosework-change-entry-form',
      'ukc-nosework-judges-book-element',
      'ukc-nosework-judges-book-handler-discrimination',
      'ukc-nosework-trial-report',
      'ukc-nosework-trial-score-sheet',
    ]);
  });

  it.each(['trial-secretary-report', 'judges-certification', 'scoresheet', 'akc-judge-report'])(
    '%s keeps All Trials with several trials and takes the only one',
    id => {
      const report = getReportById(id);
      expect(resolveTrialChoice(report, two, 'all')).toMatchObject({
        trialId: 'all',
        offersAll: true,
      });
      expect(resolveTrialChoice(report, [two[0]!], 'all')).toMatchObject({
        trialId: 't1',
        offersAll: false,
      });
    }
  );

  it.each(['check-in-sheet', 'ribbon-counts', 'show-catalog', 'ukc-nosework-entry-form'])(
    '%s is left alone',
    id => {
      expect(resolveTrialChoice(getReportById(id), [two[0]!], 'all')).toMatchObject({
        trialId: 'all',
        offersAll: true,
      });
    }
  );

  it.each([[[]], [[trial('t1', 'AKC')]]])(
    'offers no All Trials, and nothing to pick, when no trial fits a one-trial form',
    trials => {
      expect(
        resolveTrialChoice(getReportById('asca-scent-detection-trial-report'), trials, 'all')
      ).toEqual({ trialId: 'all', options: [], offersAll: false });
    }
  );

  it('keeps an explicit pick, even a trial of another registry', () => {
    const mixed = [trial('t1', 'ASCA'), trial('t2', 'AKC')];
    const choice = resolveTrialChoice(
      getReportById('asca-scent-detection-trial-report'),
      mixed,
      't2'
    );
    expect(choice.trialId).toBe('t2');
    expect(choice.options.map(t => t.id)).toEqual(['t1']);
  });
});
