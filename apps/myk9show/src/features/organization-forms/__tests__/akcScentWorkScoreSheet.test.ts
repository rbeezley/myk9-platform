import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument } from 'pdf-lib';
import { fromPartial } from '@total-typescript/shoehorn';
import type { ReportProps } from '@/lib/reports/types';
import {
  buildAKCScentWorkScoreSheetHeader,
  buildAKCScentWorkScoreSheetPdfBytes,
  type ScoreSheetValues,
} from '../akcScentWorkScoreSheet';
import { extractDrawnPdfPositions, extractDrawnPdfText } from './testPdfText';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../..');

const header = buildAKCScentWorkScoreSheetHeader(
  fromPartial<ReportProps>({
    trial: { date: '2026-04-12', eventNumber: '2026123401', registryId: 'AKC' },
    classData: {
      element: 'Buried',
      level: 'Novice',
      section: '',
      timeLimitSeconds: 120,
      timeLimitArea2Seconds: null,
      timeLimitArea3Seconds: null,
      areaCount: 1,
    },
  })
);

const dogs: ScoreSheetValues[] = [
  { ...header, armNumber: '101', breed: 'Beagle', callName: 'Rocket' },
  { ...header, armNumber: '102', breed: 'Golden Retriever', callName: 'Star' },
  { ...header, armNumber: '103', breed: 'Border Collie', callName: 'Dash' },
];

async function readScoreSheetTemplate(): Promise<Uint8Array> {
  const buffer = await readFile(resolve(repoRoot, 'docs/AKC-forms/SW-Scoresheet.pdf'));
  return new Uint8Array(buffer);
}

describe('AKC Scent Work score sheet PDF', () => {
  it('builds the header values used on each half-sheet', () => {
    expect(header).toEqual({
      className: 'Buried Novice',
      date: '4/12/2026',
      eventNumber: '2026123401',
      timeLimits: '2 min',
    });
  });

  it('uses one landscape page for every two entries', async () => {
    const bytes = await buildAKCScentWorkScoreSheetPdfBytes({
      classes: [dogs],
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
      classes: [dogs],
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

  it('does not throw when a handler/call name has a non-WinAnsi character (MYK9-846)', async () => {
    const bytes = await buildAKCScentWorkScoreSheetPdfBytes({
      classes: [[{ ...dogs[0]!, callName: 'Łukasz 😀' }]],
      templateBytes: await readScoreSheetTemplate(),
    });

    const drawnText = await extractDrawnPdfText(bytes, 0);
    expect(drawnText).toContain('Lukasz');
    expect(drawnText.join(' ')).not.toMatch(/Ł|😀/u);
  });
});
