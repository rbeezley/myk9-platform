import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument } from 'pdf-lib';
import { fromPartial } from '@total-typescript/shoehorn';
import type { ReportProps } from '@/lib/reports/types';
import {
  buildAKCScentWorkScoreSheetFilename,
  buildAKCScentWorkScoreSheetPdfBytes,
  buildAKCScentWorkScoreSheetValues,
} from '../akcScentWorkScoreSheet';
import { extractDrawnPdfPositions, extractDrawnPdfText } from './testPdfText';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../..');

const baseProps: ReportProps = fromPartial({
  showId: 'show-1',
  showName: 'Spring Scent Trial',
  trial: {
    date: '2026-04-12',
    eventNumber: '2026123401',
    registryId: 'AKC',
    trialNumber: '1',
    judgeName: 'Test Judge',
  },
  classData: {
    element: 'Buried',
    level: 'Novice',
    section: '',
    timeLimitSeconds: 120,
    timeLimitArea2Seconds: null,
    timeLimitArea3Seconds: null,
    areaCount: 1,
  },
  entries: [
    {
      id: 'entry-1',
      armband: '102',
      runOrder: 2,
      callName: 'Star',
      breed: 'Golden Retriever',
      handler: 'Sarah Johnson',
    },
    {
      id: 'entry-2',
      armband: '101',
      runOrder: 1,
      callName: 'Rocket',
      breed: 'Beagle',
      handler: 'Jamie Walker',
    },
    {
      id: 'entry-3',
      armband: '103',
      runOrder: 3,
      callName: 'Dash',
      breed: 'Border Collie',
      handler: 'Alex Lee',
    },
  ],
  sortOrder: 'run-order',
});

async function readScoreSheetTemplate(): Promise<Uint8Array> {
  const buffer = await readFile(resolve(repoRoot, 'docs/AKC-forms/SW-Scoresheet.pdf'));
  return new Uint8Array(buffer);
}

describe('AKC Scent Work score sheet PDF', () => {
  // MYK9-3767: the download and the printed score sheet must give a judge the same list.
  it('lists only the dogs the printed score sheet runs', () => {
    const sittingOut = [
      { entryStatus: 'withdrawn' },
      { entryStatus: 'scratched' },
      { checkInStatus: 'pulled' },
      { resultText: 'absent' },
      { resultText: 'withdrawn' },
      { entryStatus: 'waitlisted' },
      { entryStatus: 'pending-payment' },
      { entryStatus: 'submitted' },
      { entryStatus: 'moved' },
      { entryStatus: 'not_accepted' },
    ].map((state, index) => ({
      ...baseProps.entries[0]!,
      id: `out-${index}`,
      armband: String(200 + index),
      ...state,
    }));

    const values = buildAKCScentWorkScoreSheetValues({
      ...baseProps,
      entries: [...sittingOut, ...baseProps.entries],
    });

    expect(values.map(value => value.armNumber)).toEqual(['101', '102', '103']);
  });

  it('builds the header values used on each half-sheet', () => {
    expect(buildAKCScentWorkScoreSheetValues(baseProps)).toEqual([
      {
        armNumber: '101',
        breed: 'Beagle',
        callName: 'Rocket',
        className: 'Buried Novice',
        date: '4/12/2026',
        eventNumber: '2026123401',
        timeLimits: '2 min',
      },
      {
        armNumber: '102',
        breed: 'Golden Retriever',
        callName: 'Star',
        className: 'Buried Novice',
        date: '4/12/2026',
        eventNumber: '2026123401',
        timeLimits: '2 min',
      },
      {
        armNumber: '103',
        breed: 'Border Collie',
        callName: 'Dash',
        className: 'Buried Novice',
        date: '4/12/2026',
        eventNumber: '2026123401',
        timeLimits: '2 min',
      },
    ]);
  });

  it('uses one landscape page for every two entries', async () => {
    const bytes = await buildAKCScentWorkScoreSheetPdfBytes({
      props: baseProps,
      templateBytes: await readScoreSheetTemplate(),
    });
    const pdf = await PDFDocument.load(bytes);
    const pages = pdf.getPages();

    expect(pages).toHaveLength(2);
    expect(pages[0]?.getWidth()).toBe(792);
    expect(pages[0]?.getHeight()).toBe(612);
  });

  // MYK9-3776: positions of the blanks printed on docs/AKC-forms/SW-Scoresheet.pdf, measured
  // from the template (`pdftotext -bbox`), with the value 2-3 pt above each line.
  it('draws every value on its own blank, on both halves', async () => {
    const bytes = await buildAKCScentWorkScoreSheetPdfBytes({
      props: baseProps,
      templateBytes: await readScoreSheetTemplate(),
    });

    expect(await extractDrawnPdfPositions(bytes)).toEqual([
      { text: '4/12/2026', x: 70, y: 559 },
      { text: '2026123401', x: 224, y: 559 },
      { text: 'Buried Novice', x: 69, y: 537 },
      { text: '101', x: 298, y: 537 },
      { text: 'Rocket', x: 91, y: 515 },
      { text: 'Beagle', x: 259, y: 515 },
      { text: '2 min', x: 158, y: 467 },
      { text: '4/12/2026', x: 457, y: 559 },
      { text: '2026123401', x: 611, y: 559 },
      { text: 'Buried Novice', x: 456, y: 537 },
      { text: '102', x: 618, y: 537 },
      { text: 'Star', x: 478, y: 515 },
      { text: 'Golden Retriever', x: 646, y: 515 },
      { text: '2 min', x: 545, y: 467 },
    ]);
  });

  it('includes the event and class in the generated filename', () => {
    expect(buildAKCScentWorkScoreSheetFilename(baseProps)).toBe(
      'akc-score-sheets-2026123401-Buried-Novice.pdf'
    );
  });

  it('does not throw when a handler/call name has a non-WinAnsi character (MYK9-846)', async () => {
    const propsWithBadChar: ReportProps = fromPartial({
      ...baseProps,
      entries: [{ ...baseProps.entries[0], callName: 'Łukasz 😀' }],
    });

    const bytes = await buildAKCScentWorkScoreSheetPdfBytes({
      props: propsWithBadChar,
      templateBytes: await readScoreSheetTemplate(),
    });

    const drawnText = await extractDrawnPdfText(bytes, 0);
    expect(drawnText).toContain('Lukasz');
    expect(drawnText.join(' ')).not.toMatch(/Ł|😀/u);
  });
});
