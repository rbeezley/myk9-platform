import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';

import type { ReportEntry, ReportProps } from '@/lib/reports/types';
import { buildUKCNoseworkJudgesBookPdf } from '../ukcNoseworkJudgesBook';
import { buildUKCNoseworkScoreSheetPdf } from '../ukcNoseworkScoreSheet';
import { extractDrawnPdfPositions } from './testPdfText';

const forms = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../../docs/UKC-forms');
const template = async (name: string) => new Uint8Array(await readFile(resolve(forms, name)));
const element = () => template('NW-JudgesBook-Element.pdf');
const discrimination = () => template('NW-JudgesBook-HandlerDiscrimination.pdf');
const scoreSheet = () => template('NW-TrialScoreSheet.pdf');

function entry(overrides: Partial<ReportEntry> = {}): ReportEntry {
  return {
    id: 'e1',
    armband: '101',
    runOrder: 1,
    callName: 'Star',
    breed: 'Beagle',
    handler: 'Alice Handler',
    registrationNumber: 'P123-456',
    registeredName: 'Bluestem Night Star',
    checkInStatus: 'present',
    section: null,
    isScored: false,
    resultText: null,
    searchTimeSeconds: null,
    totalFaults: null,
    finalPlacement: null,
    entryStatus: 'accepted',
    classId: 'c1',
    classElement: 'Container',
    classLevel: 'Novice',
    classSection: 'A',
    ...overrides,
  };
}

const scored = { isScored: true, resultText: 'qualified' } as const;
const hd = { classId: 'c2', classElement: 'Handler Discrimination', classLevel: 'Excellent' };

function props(entries: ReportEntry[]): ReportProps {
  return {
    showName: 'Demo UKC Trial',
    clubName: 'Demo Nosework Club',
    sortOrder: '',
    trial: {
      date: '2027-01-09',
      trialNumber: '2',
      judgeName: 'Multiple judges',
      dayTrialNumber: 2,
    },
    allClasses: [
      {
        id: 'c1',
        trialId: 't1',
        element: 'Container',
        level: 'Novice',
        judgeName: 'Jamie Judge',
        timeLimitSeconds: 180,
      },
      {
        id: 'c2',
        trialId: 't1',
        element: 'Handler Discrimination',
        level: 'Excellent',
        judgeName: 'Robin Ref',
      },
    ],
    ukcJudgeNumbers: { 'Jamie Judge': 'J-55' },
    ukcTrialReportContext: {
      venueCity: null,
      venueState: null,
      clubNumber: 'UKC-777',
      chairperson: null,
      secretary: null,
    },
    entries,
  };
}

/** Only what the builder drew: the template's own words are not in this shape. */
const drawn = async (bytes: Uint8Array, page = 0) =>
  (await extractDrawnPdfPositions(bytes, page)).map(mark => mark.text);

const pageCount = async (bytes: Uint8Array) => (await PDFDocument.load(bytes)).getPageCount();

describe("UKC judge's books", () => {
  it('draws the header and the dog, leaving an unscored run blank', async () => {
    const pdf = await buildUKCNoseworkJudgesBookPdf(await element(), props([entry()]), 'element');

    const text = await drawn(pdf);
    expect(text).toEqual(
      expect.arrayContaining([
        'Demo Nosework Club',
        'UKC-777',
        'Jamie Judge',
        'J-55',
        'P123-456',
        'Bluestem Night Star',
        'Beagle',
        '101',
      ])
    );
    expect(text).not.toContain('NQ');
    // Trial #2, Containers, Novice, Section A.
    expect(text.filter(t => t === 'X')).toHaveLength(4);
  });

  it('ticks the boxes where the form draws them', async () => {
    const pdf = await buildUKCNoseworkJudgesBookPdf(await element(), props([entry()]), 'element');

    const ticks = (await extractDrawnPdfPositions(pdf)).filter(mark => mark.text === 'X');
    // Boxes: trial #2, Section A, Containers, Novice (612 pt page, measured from the bottom).
    expect(
      ticks.map(t => [Math.round(t.x), Math.round(t.y)]).sort((a, b) => a[0]! - b[0]!)
    ).toEqual([
      [122, 467],
      [164, 483],
      [215, 499],
      [473, 483],
    ]);
  });

  it('prints the recorded run of a scored dog also marked pulled, with no place', async () => {
    const pulled = { isScored: true, checkInStatus: 'pulled' } as const;
    const pdf = await buildUKCNoseworkJudgesBookPdf(
      await element(),
      props([
        // A device that has not synced the held ribbon still carries the old place.
        entry({ ...pulled, resultText: 'qualified', searchTimeSeconds: 45.5, finalPlacement: 1 }),
        entry({
          id: 'e2',
          armband: '102',
          runOrder: 2,
          ...pulled,
          resultText: 'excused',
          resultReason: 'Eliminated during search',
        }),
      ]),
      'element'
    );

    const text = await drawn(pdf);
    expect(text).toEqual(
      expect.arrayContaining(['00:45.50', 'EX', '#102 Eliminated during search'])
    );
    expect(text).not.toContain('AB');
    // The page number and page count are the only 1s: neither dog prints a place.
    expect(text.filter(t => t === '1')).toHaveLength(2);
  });

  it('prints what the phones recorded for the judge to check', async () => {
    const pdf = await buildUKCNoseworkJudgesBookPdf(
      await element(),
      props([
        entry({ ...scored, searchTimeSeconds: 45.5, finalPlacement: 1 }),
        entry({
          id: 'e2',
          armband: '102',
          runOrder: 2,
          isScored: true,
          resultText: 'excused',
          resultReason: 'Eliminated during search',
        }),
        entry({ id: 'e3', armband: '103', runOrder: 3, checkInStatus: 'pulled' }),
      ]),
      'element'
    );

    const text = await drawn(pdf);
    expect(text).toEqual(
      expect.arrayContaining(['00:45.50', '1', 'EX', 'AB', '#102 Eliminated during search'])
    );
  });

  it('carries long reasons in full on a following page', async () => {
    const excused = (armband: string) =>
      entry({
        id: armband,
        armband,
        isScored: true,
        resultText: 'excused',
        resultReason: `${'long reason '.repeat(12)}end of ${armband}`,
      });

    const pdf = await buildUKCNoseworkJudgesBookPdf(
      await element(),
      props([excused('101'), excused('102')]),
      'element'
    );

    expect(await pageCount(pdf)).toBe(2);
    expect(await drawn(pdf)).toContain('See the reasons page that follows');
    const reasons = (await drawn(pdf, 1)).join(' ');
    expect(reasons).toContain('end of 101');
    expect(reasons).toContain('end of 102');
  });

  it('leaves the trial number blank when two same-day trials cannot be ordered', async () => {
    const unordered = props([entry()]);
    const pdf = await buildUKCNoseworkJudgesBookPdf(
      await element(),
      { ...unordered, trial: { ...unordered.trial!, dayTrialNumber: undefined } },
      'element'
    );

    // Containers, Novice and Section A only.
    expect((await drawn(pdf)).filter(t => t === 'X')).toHaveLength(3);
  });

  it('gives each class division its own page and continues past fourteen dogs', async () => {
    const many = Array.from({ length: 15 }, (_, i) =>
      entry({ id: `a${i}`, armband: String(200 + i), runOrder: i + 1 })
    );
    const sectionB = entry({ id: 'b', classId: 'c3', classSection: 'B', armband: '300' });

    const pdf = await buildUKCNoseworkJudgesBookPdf(
      await element(),
      props([sectionB, ...many, entry(hd)]),
      'element'
    );

    expect(await pageCount(pdf)).toBe(3);
    expect(await drawn(pdf, 1)).toEqual(expect.arrayContaining(['214', '15', '2']));
    expect(await drawn(pdf, 2)).toContain('300');
  });

  it('keeps discrimination classes in their own book and leaves withdrawn dogs out', async () => {
    const entries = [
      entry(),
      entry({ ...hd, id: 'h1', armband: '401' }),
      entry({ ...hd, id: 'h2', armband: '402', entryStatus: 'withdrawn' }),
    ];

    const pdf = await buildUKCNoseworkJudgesBookPdf(
      await discrimination(),
      props(entries),
      'handler-discrimination'
    );

    const text = await drawn(pdf);
    expect(await pageCount(pdf)).toBe(1);
    expect(text).toEqual(expect.arrayContaining(['401', 'Robin Ref']));
    expect(text).not.toContain('101');
    expect(text).not.toContain('402');
    // No number on file for this judge, and none borrowed from another.
    expect(text).not.toContain('J-55');
  });

  it('still prints a headed blank book when nobody is entered', async () => {
    const pdf = await buildUKCNoseworkJudgesBookPdf(await element(), props([]), 'element');

    expect(await pageCount(pdf)).toBe(1);
    expect(await drawn(pdf)).toContain('Demo Nosework Club');
  });
});

describe('UKC trial score sheet', () => {
  it('prints one sheet per dog still to run, with the scoring left blank', async () => {
    const pdf = await buildUKCNoseworkScoreSheetPdf(
      await scoreSheet(),
      props([
        entry(),
        entry({ ...scored, id: 'done', armband: '103', runOrder: 3, searchTimeSeconds: 45.5 }),
        entry({ id: 'e2', armband: '102', runOrder: 2, checkInStatus: 'pulled' }),
        entry({ ...hd, id: 'h1', armband: '401' }),
      ])
    );

    expect(await pageCount(pdf)).toBe(2);
    const first = await drawn(pdf, 0);
    expect(first).toEqual(
      expect.arrayContaining(['01', '09', '27', '101', '3', 'Bluestem Night Star', 'J-55'])
    );
    expect(await drawn(pdf, 1)).not.toContain('103');
    // Class, Section A, Novice, Element, Containers.
    expect(first.filter(t => t === 'X')).toHaveLength(5);
    // Handler Discrimination, Section A, Excellent.
    expect((await drawn(pdf, 1)).filter(t => t === 'X')).toHaveLength(3);
  });
});

describe("UKC trial score sheet: the dog's alert", () => {
  const master = (alertBehavior: string | undefined, level = 'Master') =>
    props([entry({ classLevel: level, ...(alertBehavior ? { alertBehavior } : {}) })]);
  const marks = async (input: ReportProps) =>
    extractDrawnPdfPositions(await buildUKCNoseworkScoreSheetPdf(await scoreSheet(), input));
  /** Marks on the alert's two lines, which sit between the dog's name and the class boxes. */
  const onAlertLines = async (input: ReportProps) =>
    (await marks(input)).filter(mark => mark.y > 615 && mark.y < 640);

  it.each(['Master', 'Elite'])('prints the alert on a %s sheet', async level => {
    const drawnLines = await onAlertLines(master('Paws at the hide', level));
    expect(drawnLines.map(mark => mark.text)).toEqual(['Paws at the hide']);
  });

  it('leaves the line blank below Master and for a dog with no alert', async () => {
    expect(await onAlertLines(master('Paws at the hide', 'Superior'))).toEqual([]);
    expect(await onAlertLines(master(undefined))).toEqual([]);
  });

  it('carries a long alert onto a second line in full', async () => {
    const alert =
      'Freezes with nose on source and then looks back over the left shoulder at the handler. '
        .repeat(3)
        .slice(0, 200)
        .trim();

    const drawnLines = await onAlertLines(master(alert));

    expect(drawnLines).toHaveLength(2);
    expect(drawnLines.map(mark => mark.text).join(' ')).toBe(alert);
  });
});
