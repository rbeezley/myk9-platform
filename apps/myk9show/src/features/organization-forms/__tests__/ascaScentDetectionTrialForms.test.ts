import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';

import type { ReportEntry, ReportProps } from '@/lib/reports/types';
import {
  buildASCAScentDetectionTrialReportPdf,
  buildASCAScentDetectionTrialRosterPdf,
} from '../ascaScentDetectionTrialForms';
import { extractDrawnPdfText } from './testPdfText';

const forms = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../../../docs/rulebooks/asca-scent-detection-forms'
);
const template = async (name: string) => new Uint8Array(await readFile(resolve(forms, name)));

function entry(overrides: Partial<ReportEntry>): ReportEntry {
  return {
    id: 'e1',
    dogId: 'dog-1',
    armband: '101',
    runOrder: 1,
    callName: 'Star',
    breed: 'Australian Shepherd',
    handler: 'Alice Handler',
    registrationNumber: 'E12345',
    registeredName: 'Bluestem Night Star',
    checkInStatus: 'present',
    section: null,
    isScored: true,
    resultText: 'qualified',
    searchTimeSeconds: 45.5,
    totalFaults: 0,
    finalPlacement: 1,
    classId: 'c1',
    classElement: 'Container',
    classLevel: 'Novice',
    classSection: '',
    ...overrides,
  };
}

const interior = { id: 'e2', classId: 'c2', classElement: 'Interior' };

const props: ReportProps = {
  showName: 'Demo ASCA Trial',
  clubName: 'Demo ASCA Club',
  showLocation: 'Topeka, KS',
  sortOrder: '',
  officials: {
    chairperson: null,
    secretary: {
      name: 'Sam Secretary',
      streetAddress: null,
      city: null,
      state: null,
      zipCode: null,
      phone: null,
      email: null,
    },
  },
  trial: { date: '2026-06-12', trialNumber: '1', judgeName: 'Pat Judge', registryId: 'ASCA' },
  allClasses: [
    { id: 'c1', trialId: 't1', element: 'Container', level: 'Novice', hides: 1 },
    { id: 'c2', trialId: 't1', element: 'Interior', level: 'Novice', hides: 2 },
    { id: 'c3', trialId: 't1', element: 'Exterior', level: 'Open', section: 'C' },
  ],
  entries: [
    entry({}),
    entry(interior),
    entry({
      id: 'e3',
      dogId: 'dog-2',
      armband: '102',
      callName: 'Dash',
      registeredName: 'Prairie Dash',
      handler: 'Bob Handler',
      resultText: 'nq',
      finalPlacement: null,
      classId: 'c3',
      classElement: 'Exterior',
      classLevel: 'Open',
      classSection: 'C',
    }),
  ],
};

describe('ASCA Trial Report', () => {
  it('lists each qualifying run with the header and the settled HIT, and no other run', async () => {
    const drawn = await extractDrawnPdfText(
      await buildASCAScentDetectionTrialReportPdf(
        await template('ASCA_Scent-Trial-Report.pdf'),
        props
      )
    );

    expect(drawn).toEqual(
      expect.arrayContaining([
        'Demo ASCA Club',
        'Sam Secretary',
        '6/12/2026',
        'Topeka, KS',
        'Pat Judge',
        '101 Star',
        'E12345',
        'Bluestem Night Star',
        'Novice',
        'Container',
        'Interior',
        'Alice Handler',
      ])
    );
    expect(drawn.filter(text => text === 'Bluestem Night Star')).toHaveLength(2);
    expect(drawn).not.toContain('Prairie Dash');
  });

  it('names a dog with no registration by its call name', async () => {
    const drawn = await extractDrawnPdfText(
      await buildASCAScentDetectionTrialReportPdf(await template('ASCA_Scent-Trial-Report.pdf'), {
        ...props,
        entries: [entry({ registrationNumber: null, registeredName: null, callName: 'Biscuit' })],
      })
    );

    expect(drawn).toContain('Biscuit');
  });

  it('ticks Level C and a junior handler', async () => {
    const drawn = await extractDrawnPdfText(
      await buildASCAScentDetectionTrialReportPdf(await template('ASCA_Scent-Trial-Report.pdf'), {
        ...props,
        entries: [entry({ classSection: 'C', handlerIsJunior: true })],
      })
    );

    expect(drawn.filter(text => text === 'X')).toHaveLength(2);
  });

  it('continues a long list on a second copy of the form', async () => {
    const entries = Array.from({ length: 16 }, (_, i) =>
      entry({ id: `e${i}`, dogId: `d${i}`, armband: String(200 + i) })
    );
    const bytes = await buildASCAScentDetectionTrialReportPdf(
      await template('ASCA_Scent-Trial-Report.pdf'),
      { ...props, entries }
    );

    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(2);
    expect(await extractDrawnPdfText(bytes, 1)).toEqual(
      expect.arrayContaining(['Demo ASCA Club', '215'])
    );
  });
});

describe('ASCA Trial Roster', () => {
  it('lists every run with the columns of the form', async () => {
    const drawn = await extractDrawnPdfText(
      await buildASCAScentDetectionTrialRosterPdf(await template('ASCA_SD-Trial-Roster.pdf'), props)
    );

    expect(drawn).toEqual(
      expect.arrayContaining([
        'Sam Secretary',
        'Dash',
        'Australian Shepherd',
        'Open',
        'X',
        'Exterior',
        'Bob Handler',
        '00:45.50',
        'Q',
        'NQ',
      ])
    );
    expect(drawn.filter(text => text === 'Star')).toHaveLength(2);
  });

  it('writes Ex and ABS for an excused and an absent run', async () => {
    const drawn = await extractDrawnPdfText(
      await buildASCAScentDetectionTrialRosterPdf(await template('ASCA_SD-Trial-Roster.pdf'), {
        ...props,
        entries: [
          entry({ resultText: 'excused' }),
          entry({ id: 'e2', resultText: 'absent', runOrder: 2 }),
        ],
      })
    );

    expect(drawn).toEqual(expect.arrayContaining(['Ex', 'ABS']));
  });
});

describe('ASCA trial forms: which runs count', () => {
  const report = async (entries: ReportEntry[]) =>
    extractDrawnPdfText(
      await buildASCAScentDetectionTrialReportPdf(await template('ASCA_Scent-Trial-Report.pdf'), {
        ...props,
        entries,
      })
    );
  const roster = async (entries: ReportEntry[]) =>
    extractDrawnPdfText(
      await buildASCAScentDetectionTrialRosterPdf(await template('ASCA_SD-Trial-Roster.pdf'), {
        ...props,
        entries,
      })
    );
  const gone = [
    entry({ id: 'e4', registeredName: 'Withdrawn Dog', entryStatus: 'withdrawn' }),
    entry({ id: 'e5', registeredName: 'Pulled Dog', checkInStatus: 'pulled' }),
  ];

  it('keeps a withdrawn or pulled dog off the qualifying list, whatever score it kept', async () => {
    const drawn = await report(gone);

    expect(drawn).not.toContain('Withdrawn Dog');
    expect(drawn).not.toContain('Pulled Dog');
  });

  it('shows them on the roster as WD and ABS, not Q', async () => {
    const drawn = await roster(gone);

    expect(drawn).toEqual(expect.arrayContaining(['WD', 'ABS']));
    expect(drawn).not.toContain('Q');
  });

  it('leaves a waitlisted or unreviewed entry off the roster and writes DQ', async () => {
    const drawn = await roster([
      entry({
        id: 'e4',
        callName: 'Waiting',
        entryStatus: 'waitlisted',
        checkInStatus: null,
        resultText: null,
      }),
      entry({
        id: 'e5',
        callName: 'Unreviewed',
        entryStatus: 'submitted',
        checkInStatus: null,
        resultText: null,
      }),
      entry({ id: 'e6', callName: 'Barker', resultText: 'disqualified' }),
    ]);

    expect(drawn).not.toContain('Waiting');
    expect(drawn).not.toContain('Unreviewed');
    expect(drawn).toEqual(expect.arrayContaining(['Barker', 'DQ']));
  });

  it('prints no score for a dog that did not run', async () => {
    const drawn = await roster([entry({ entryStatus: 'withdrawn', totalFaults: 7 })]);

    expect(drawn).not.toContain('7');
    expect(drawn).not.toContain('00:45.50');
  });

  it('names no High in Trial winner who was pulled after qualifying', async () => {
    const drawn = await report([
      entry({ checkInStatus: 'pulled' }),
      entry({ ...interior, checkInStatus: 'pulled' }),
    ]);

    expect(drawn).not.toContain('101 Star');
  });
});
