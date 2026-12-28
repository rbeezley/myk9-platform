import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@/test/utils/testUtils';
import { ReportPreview } from '../ReportPreview';
import { reportRegistry } from '@/lib/reports/reportRegistry';
import type { DbClass, DbEntry, DbTrial } from '@/types/database-mappings';
import type { Show } from '@/types/show-types';
import { fromAny } from '@total-typescript/shoehorn';

const show = {
  id: 'show-1',
  name: 'Spring Trial',
  organization: 'AKC',
  clubName: 'Calm Canine Club',
  startDate: '2026-05-11',
  endDate: '2026-05-12',
} as Show;

const trials = fromAny<DbTrial[], unknown>([
  { id: 'trial-1', trial_number: 1, date: '2026-05-11', registry_id: 'AKC' },
  { id: 'trial-2', trial_number: 2, date: '2026-05-12', registry_id: 'AKC' },
]);

const classes = fromAny<DbClass[], unknown>([
  {
    id: 'class-1',
    trial_id: 'trial-1',
    element: 'Buried',
    level: 'Novice',
    section: '',
    judge_assignments: [{ person_id: 'j1', people: { first_name: 'Judge', last_name: 'One' } }],
  },
  {
    id: 'class-2',
    trial_id: 'trial-2',
    element: 'Interior',
    level: 'Novice',
    section: '',
    judge_assignments: [{ person_id: 'j2', people: { first_name: 'Judge', last_name: 'Two' } }],
  },
]);

const entries = fromAny<DbEntry[], unknown>([
  {
    id: 'entry-1',
    class_id: 'class-1',
    armband: 101,
    result_status: 'qualified',
    is_scored: true,
    dog: { call_name: 'Scout', breed: 'Beagle', owner: { first_name: 'Jane', last_name: 'H' } },
  },
  {
    id: 'entry-2',
    class_id: 'class-2',
    armband: 202,
    result_status: 'qualified',
    is_scored: true,
    dog: { call_name: 'Riley', breed: 'Corgi', owner: { first_name: 'Alex', last_name: 'H' } },
  },
]);

const trialOnlyReports = reportRegistry.filter(
  r =>
    r.enabled &&
    !r.pdfOnly &&
    // It has no preview: the page shows its trial list instead (MYK9-3424).
    r.id !== 'before-trial-packet' &&
    (r.registryId === undefined || r.registryId === 'AKC') &&
    r.scopes.includes('trial') &&
    !r.scopes.includes('show') &&
    !r.scopes.includes('class')
);

describe('ReportPreview with Trial = All Trials (MYK9-2717)', () => {
  it('covers the trial-only reports', () => {
    expect(trialOnlyReports.length).toBeGreaterThan(0);
  });

  it.each(trialOnlyReports.map(r => [r.id] as const))(
    '%s prints one page per trial, never a blank page',
    async reportId => {
      render(
        <ReportPreview
          reportType={reportId}
          show={show}
          trials={trials}
          classes={classes}
          entries={entries}
          trialId="all"
          classId="all"
          dogId="all"
          sortOrder="run-order"
          isLoading={false}
          isError={false}
          dataState="ready"
        />
      );
      const frame = await screen.findByTitle('Report Preview');
      const doc = (frame as HTMLIFrameElement).contentDocument;
      await waitFor(() => {
        expect(doc?.querySelectorAll('.report-page').length).toBeGreaterThanOrEqual(2);
      });
      // Not two empty pages, and not two copies of the first trial.
      const texts = Array.from(doc?.querySelectorAll('.report-page') ?? []).map(page =>
        (page.textContent ?? '').replace(/\s+/g, ' ').trim()
      );
      expect(texts.every(text => text.length > 0)).toBe(true);
      expect(new Set(texts).size).toBe(texts.length);
    }
  );

  it("prints each trial's own judge on the Judge's Certification", async () => {
    render(
      <ReportPreview
        reportType="judges-certification"
        show={show}
        trials={trials}
        classes={classes}
        entries={entries}
        trialId="all"
        classId="all"
        dogId="all"
        sortOrder="run-order"
        isLoading={false}
        isError={false}
        dataState="ready"
      />
    );
    const frame = (await screen.findByTitle('Report Preview')) as HTMLIFrameElement;
    await waitFor(() => {
      const text = frame.contentDocument?.body.textContent ?? '';
      expect(text).toContain('Judge One');
      expect(text).toContain('Judge Two');
    });
  });

  it('says so, instead of leaving a blank frame, when the show has no trials', () => {
    render(
      <ReportPreview
        reportType="trial-secretary-report"
        show={show}
        trials={[]}
        classes={[]}
        entries={[]}
        trialId="all"
        classId="all"
        dogId="all"
        sortOrder="run-order"
        isLoading={false}
        isError={false}
        dataState="ready"
      />
    );
    expect(screen.getByRole('status')).toHaveTextContent(/no trials yet/i);
    expect(screen.queryByTitle('Report Preview')).toBeNull();
  });
});

describe('Results Sheet for all classes (MYK9-3689)', () => {
  it('leaves out a class with no dog to list', async () => {
    const emptyClass = fromAny<DbClass, unknown>({
      id: 'class-empty',
      trial_id: 'trial-1',
      element: 'Exterior',
      level: 'Master',
      section: '',
    });
    render(
      <ReportPreview
        reportType="results-sheet"
        show={show}
        trials={trials}
        classes={[...classes, emptyClass]}
        entries={entries}
        trialId="all"
        classId="all"
        dogId="all"
        sortOrder="placement"
        isLoading={false}
        isError={false}
        dataState="ready"
      />
    );
    const frame = (await screen.findByTitle('Report Preview')) as HTMLIFrameElement;
    await waitFor(() => {
      expect(frame.contentDocument?.querySelectorAll('.report-page')).toHaveLength(2);
    });
    expect(frame.contentDocument?.body.textContent).not.toContain('Exterior');
  });
});
