import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import type { ReportProps } from '@/lib/reports/types';
import { fillPdfForm } from '../pdfForm';
import {
  ascaGrossReceiptsCopies,
  buildASCAScentDetectionGrossReceiptsValues,
} from '../ascaScentDetectionGrossReceipts';
import {
  buildASCAScentDetectionPostEventEvaluationValues,
  countASCAPostEventRuns,
} from '../ascaScentDetectionPostEventEvaluation';
import { ASCA_SCENT_DETECTION_POST_EVENT_EVALUATION_FIELDS } from '../ascaScentDetectionPostEventEvaluationFields';

const reportProps = {
  clubName: 'Demo ASCA Club',
  entries: [
    {
      armband: '101',
      breed: 'Australian Shepherd',
      callName: 'Star',
      checkInStatus: 'present',
      dogId: 'dog-1',
      finalPlacement: 1,
      handler: 'Alice Handler',
      id: 'entry-1',
      isScored: true,
      resultText: 'Q',
      runOrder: 1,
      searchTimeSeconds: 45,
      section: null,
      totalFaults: 0,
      registrationNumber: 'E12345',
    },
    {
      armband: '102',
      breed: 'Border Collie',
      callName: 'Dash',
      checkInStatus: 'present',
      dogId: 'dog-2',
      finalPlacement: null,
      handler: 'Bob Handler',
      id: 'entry-2',
      isScored: true,
      resultText: 'NQ',
      runOrder: 2,
      searchTimeSeconds: null,
      section: null,
      totalFaults: null,
      registrationNumber: 'E67890',
    },
    {
      armband: '103',
      breed: 'Poodle',
      callName: 'Pip',
      checkInStatus: 'present',
      dogId: 'dog-3',
      finalPlacement: null,
      handler: 'Alice Handler',
      id: 'entry-3',
      isScored: true,
      resultText: 'Excused',
      runOrder: 3,
      searchTimeSeconds: null,
      section: null,
      totalFaults: null,
      registrationNumber: null,
    },
  ],
  organization: 'ASCA',
  showDates: 'June 12-13, 2026',
  showName: 'Demo ASCA Trial',
  sortOrder: '',
  trial: {
    date: '2026-06-12',
    judgeName: 'Pat Judge',
    registryId: 'ASCA',
    trialNumber: 'ASCA-2026-1',
  },
} satisfies ReportProps;

const base = reportProps.entries[0];
const showProps = {
  ...reportProps,
  showLocation: 'Fairgrounds, Topeka, KS',
  entries: [
    { ...base, id: 'a', trialId: 't1', classId: 'c1' },
    { ...base, id: 'b', trialId: 't1', classId: 'c1', entryStatus: 'withdrawn' },
    {
      ...base,
      id: 'c',
      trialId: 't1',
      classId: 'c1',
      entryStatus: 'submitted',
      resultText: null,
      checkInStatus: null,
    },
    { ...base, id: 'd', trialId: 't2', classId: 'c3' },
    { ...base, id: 'e', trialId: 't2', classId: 'c4' },
    { ...base, id: 'f', trialId: 'akc', classId: 'c5' },
  ],
  allTrials: [
    {
      id: 't1',
      date: '2026-06-12',
      trialNumber: '1',
      registryId: 'ASCA',
      plannedStartTime: '9:00 AM',
      eventNumber: 'S-100',
    },
    { id: 't2', date: '2026-06-13', trialNumber: '2', registryId: 'ASCA' },
    { id: 'akc', date: '2026-06-13', trialNumber: '3', registryId: 'AKC' },
  ],
  allClasses: [
    { id: 'c1', trialId: 't1', element: 'Container', level: 'Novice', judgeName: 'Pat Judge' },
    { id: 'c2', trialId: 't1', element: 'Interior', level: 'Novice', judgeName: 'Lee Judge' },
    { id: 'c3', trialId: 't2', element: 'Container', level: 'Novice' },
    { id: 'c4', trialId: 't2', element: 'Vehicle', level: 'Novice', status: 'cancelled' },
  ],
} satisfies ReportProps;

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../..');

async function readTemplatePdf(sourcePath: string): Promise<Uint8Array> {
  const buffer = await readFile(resolve(repoRoot, sourcePath));
  return new Uint8Array(buffer);
}

describe('ASCA Scent Detection closeout PDFs', () => {
  it('fills every trial, its runs and dues, the location and judges on Gross Receipts', async () => {
    const bytes = await fillPdfForm(
      await readTemplatePdf(
        'docs/rulebooks/asca-scent-detection-forms/ASCA_ScentDetectionGrossReceiptsReport.pdf'
      ),
      buildASCAScentDetectionGrossReceiptsValues(showProps)
    );
    const form = (await PDFDocument.load(bytes)).getForm();
    const read = (name: string) => form.getTextField(name).getText();

    expect(read('Name of Affiliate Club.0')).toBe('Demo ASCA Club');
    expect(read('Event Dates')).toBe('June 12-13, 2026');
    expect(read('Event Location')).toBe('Fairgrounds, Topeka, KS');
    // Trial 1: the accepted and the withdrawn-after-acceptance run; not the unreviewed one.
    expect([read('T1'), read('Text7.0.1')]).toEqual(['2', '$2.00']);
    // Trial 2: the cancelled class's entry is not a run.
    expect([read('T2'), read('Text7.1.1')]).toEqual(['1', '$1.00']);
    expect(read('Total Event Dues')).toBe('$3.00');
    expect([read('Text3.0.0'), read('Text4.0.0')]).toEqual(['6/12/2026', '9:00 AM']);
    expect([read('Text5.0.0'), read('Text6.0.0')]).toEqual(['Pat Judge', 'Lee Judge']);
    expect(read('Text8.0.0')).toBe('S-100');
    expect(read('Text3.0.1')).toBe('6/13/2026');
    // An AKC trial of the same show takes no row.
    expect(read('T3')).toBeUndefined();
  });

  it('continues a show with more than eight ASCA trials on a second form', () => {
    const allTrials = Array.from({ length: 9 }, (_, i) => ({
      id: `n${i}`,
      date: '2026-06-12',
      trialNumber: String(i + 1),
      registryId: 'ASCA',
    }));
    const copies = ascaGrossReceiptsCopies({ ...showProps, allTrials });

    expect(copies.map(copy => copy.allTrials?.length)).toEqual([8, 1]);
  });

  it('counts ASCA post-event run outcomes from result text', () => {
    expect(countASCAPostEventRuns(reportProps.entries)).toEqual({
      excusals: 1,
      nonQualifyingRuns: 1,
      qualifyingRuns: 1,
    });
  });

  it('does not guess unknown ASCA post-event run outcomes', () => {
    expect(
      countASCAPostEventRuns([
        ...reportProps.entries,
        {
          ...reportProps.entries[0],
          callName: 'Mystery',
          dogId: 'dog-4',
          handler: 'Cara Handler',
          id: 'entry-4',
          resultText: 'ABS',
        },
      ])
    ).toEqual({
      excusals: 1,
      nonQualifyingRuns: 1,
      qualifyingRuns: 1,
    });
  });

  it('fills the official ASCA post-event PDF with derivable count values', async () => {
    const values = buildASCAScentDetectionPostEventEvaluationValues(reportProps);
    const bytes = await fillPdfForm(
      await readTemplatePdf(
        'docs/rulebooks/asca-scent-detection-forms/ASCA_scentpostevaluationform.pdf'
      ),
      values
    );
    const form = (await PDFDocument.load(bytes)).getForm();

    expect(
      form.getTextField(ASCA_SCENT_DETECTION_POST_EVENT_EVALUATION_FIELDS.clubName).getText()
    ).toBe('Demo ASCA Club');
    expect(
      form.getTextField(ASCA_SCENT_DETECTION_POST_EVENT_EVALUATION_FIELDS.eventDate).getText()
    ).toBe('June 12-13, 2026');
    expect(
      form.getTextField(ASCA_SCENT_DETECTION_POST_EVENT_EVALUATION_FIELDS.dogsEntered).getText()
    ).toBe('3');
    expect(
      form.getTextField(ASCA_SCENT_DETECTION_POST_EVENT_EVALUATION_FIELDS.handlers).getText()
    ).toBe('2');
    expect(
      form.getTextField(ASCA_SCENT_DETECTION_POST_EVENT_EVALUATION_FIELDS.qualifyingRuns).getText()
    ).toBe('1');
    expect(
      form
        .getTextField(ASCA_SCENT_DETECTION_POST_EVENT_EVALUATION_FIELDS.nonQualifyingRuns)
        .getText()
    ).toBe('1');
    expect(
      form.getTextField(ASCA_SCENT_DETECTION_POST_EVENT_EVALUATION_FIELDS.excusals).getText()
    ).toBe('1');
    expect(values.text).not.toHaveProperty(
      ASCA_SCENT_DETECTION_POST_EVENT_EVALUATION_FIELDS.signature
    );
    expect(
      form.getField(ASCA_SCENT_DETECTION_POST_EVENT_EVALUATION_FIELDS.signature).constructor.name
    ).toBe('PDFSignature');
  });
});
