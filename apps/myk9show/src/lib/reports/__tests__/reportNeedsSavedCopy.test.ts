import { describe, expect, it } from 'vitest';

import { reportNeedsSavedCopy, reportRegistry } from '../reportRegistry';

describe('reportNeedsSavedCopy (MYK9-3693)', () => {
  // Every report with results or money. A new report lands here until it says otherwise.
  it('holds back exactly the reports with results or money', () => {
    const held = reportRegistry.map(report => report.id).filter(reportNeedsSavedCopy);

    expect(held.sort()).toEqual([
      'akc-judge-report',
      'asca-high-in-trial',
      'asca-scent-detection-gross-receipts',
      'asca-scent-detection-post-event-evaluation',
      'asca-scent-detection-trial-report',
      'asca-scent-detection-trial-roster',
      'financial-report',
      'high-in-trial',
      'judges-certification',
      'result-catalog',
      'result-labels',
      'results-sheet',
      'ribbon-counts',
      'trial-secretary-certification',
      'trial-secretary-report',
      'ukc-nosework-trial-report',
    ]);
  });
});
