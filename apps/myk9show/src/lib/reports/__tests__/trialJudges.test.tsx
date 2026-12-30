import { describe, expect, it } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { AKCJudgeReport } from '@/components/reports/AKCJudgeReport';
import { TrialChairmanReport } from '@/components/reports/TrialChairmanReport';
import { TrialSecretaryReport } from '@/components/reports/TrialSecretaryReport';
import { buildAKCJudgeReportValues } from '@/features/organization-forms/akcJudgeReport';
import { AKC_JUDGE_REPORT_FIELDS } from '@/features/organization-forms/akcJudgeReportFields';
import { buildAKCScentWorkCertificationPageValues } from '@/features/organization-forms/akcScentWorkCertificationPage';
import { buildAKCTrialChairmanReportValues } from '@/features/organization-forms/akcTrialChairmanReport';
import { AKC_TRIAL_CHAIRMAN_REPORT_FIELDS } from '@/features/organization-forms/akcTrialChairmanReportFields';
import {
  buildOfficialPdfFilename,
  getOfficialPdfMissingFieldLabels,
  getOfficialPdfReportConfig,
  officialPdfCopies,
} from '@/features/organization-forms/officialPdfReports';
import type { ReportProps } from '../types';

const cls = (id: string, element: string, judgeName: string, status = 'completed') => ({
  id,
  trialId: 't1',
  element,
  level: 'Novice',
  status,
  judgeName,
});

const twoJudges: ReportProps = {
  showName: 'Fall Trial',
  clubName: 'Demo Club',
  sortOrder: '',
  entries: [],
  trial: {
    date: '2026-12-06',
    trialNumber: '1',
    eventNumber: '2026123401',
    registryId: 'AKC',
    judgeName: 'Multiple judges',
  },
  allClasses: [
    cls('a', 'Interior', 'Anthony Ginter'),
    cls('b', 'Container', 'Pat Donovan'),
    cls('c', 'Buried', 'TBD', 'cancelled'),
  ],
};

const config = () => getOfficialPdfReportConfig('akc-judge-report', twoJudges)!;
const text = (html: HTMLElement) => html.textContent ?? '';

describe('official forms for a two-judge trial (MYK9-3514)', () => {
  it("prints one Judge's Report per judge, with that judge's classes and the event number", () => {
    const entries = ['a', 'b'].map(classId => ({
      id: `dog-${classId}`,
      classId,
      resultText: 'q',
    }));
    const { container } = render(
      <AKCJudgeReport {...twoJudges} entries={entries as ReportProps['entries']} />
    );
    // Two pages a judge, as AKC's form is.
    const [ginter, ginterPage2, donovan, donovanPage2, ...rest] = Array.from(
      container.querySelectorAll<HTMLElement>('.report-page')
    );
    expect(rest).toEqual([]);
    expect(text(ginter!)).toContain('Anthony Ginter');
    expect(text(ginter!)).toContain('Classes Judged: Interior Novice');
    expect(text(ginter!)).not.toContain('Container');
    expect(text(ginter!)).toContain('Event Number(s):2026123401');
    expect(text(donovan!)).toContain('Pat Donovan');
    expect(text(donovan!)).toContain('Classes Judged: Container Novice');
    expect(text(ginterPage2!)).toContain('Anthony Ginter');
    expect(text(donovanPage2!)).toContain('Pat Donovan');
    expect(text(container)).not.toContain('Multiple judges');
  });

  it("downloads one Judge's Report per judge, each in its own file", () => {
    const copies = officialPdfCopies(config(), twoJudges);
    expect(
      copies.map(copy => buildAKCJudgeReportValues(copy).text?.[AKC_JUDGE_REPORT_FIELDS.judgeName])
    ).toEqual(['Anthony Ginter', 'Pat Donovan']);
    expect(copies.map(copy => buildOfficialPdfFilename(config(), copy))).toEqual([
      'akc-judge-report-1-Anthony-Ginter.pdf',
      'akc-judge-report-1-Pat-Donovan.pdf',
    ]);
    // Every copy has its judge, so only the two blanks a person fills in are reported.
    expect(getOfficialPdfMissingFieldLabels('akc-judge-report', twoJudges)).toEqual([
      'Location',
      'Judge Email',
    ]);
  });

  it('leaves Event Number(s) blank on paper rather than printing the trial number', () => {
    const noNumber = { ...twoJudges, trial: { ...twoJudges.trial!, eventNumber: undefined } };
    const { container } = render(<AKCJudgeReport {...noNumber} />);
    const cell = Array.from(container.querySelectorAll('td')).find(
      td => td.textContent === 'Event Number(s):'
    );
    expect(cell?.nextElementSibling?.textContent).toBe('');
  });

  it.each([
    ['Trial Chairman', TrialChairmanReport],
    ['Trial Secretary', TrialSecretaryReport],
  ])('names both judges on the %s Report', (_name, Report) => {
    const { container } = render(<Report {...twoJudges} />);
    expect(text(container)).toContain('Anthony Ginter, Pat Donovan');
    expect(text(container)).not.toContain('Multiple judges');
    expect(text(container)).not.toContain('TBD');
  });

  it('leaves a cancelled class off the Certification Page PDF, as on screen', () => {
    const cancelled = {
      ...twoJudges,
      allClasses: [...twoJudges.allClasses!, cls('d', 'Exterior', 'Casey Lee', 'cancelled')],
    };
    expect(buildAKCScentWorkCertificationPageValues(cancelled).map(page => page.judgeName)).toEqual(
      ['Anthony Ginter', 'Pat Donovan']
    );
  });

  it('fills the Trial Chairman PDF with the same judges', () => {
    const values = buildAKCTrialChairmanReportValues(twoJudges).text!;
    expect(values[AKC_TRIAL_CHAIRMAN_REPORT_FIELDS.judge1]).toBe('Anthony Ginter');
    expect(values[AKC_TRIAL_CHAIRMAN_REPORT_FIELDS.judge2]).toBe('Pat Donovan');
    expect(values).not.toHaveProperty(AKC_TRIAL_CHAIRMAN_REPORT_FIELDS.judge3);
  });
});
