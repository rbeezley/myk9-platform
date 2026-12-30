import { jsPDF } from 'jspdf';
import { describe, expect, it } from 'vitest';
import { buildEmergencyPacketModel } from './emergencyTrialPacket';
import { buildEmergencyTrialPacketPdf } from './buildEmergencyTrialPacketPdf';
import type { EmergencyPacketInput, PacketReportEntry } from './types';

const PAGE_WIDTH = 215.9;
const PAGE_HEIGHT = 279.4;

function entry(index: number): PacketReportEntry {
  return {
    id: `entry-${index}`,
    armband: String(100 + index),
    runOrder: index,
    callName: `Dog${index}`,
    breed: 'Nova Scotia Duck Tolling Retriever',
    handler: 'Alexandria Montgomery-Featherstonehaugh',
    registrationNumber: `SR0000000${index}`,
    section: null,
    classId: 'class-1',
    trialId: 'trial-1',
  };
}

function input(dogs: number, numAreas = 3): EmergencyPacketInput {
  return {
    generatedAt: '2027-03-01T12:00:00Z',
    show: { id: 'show-1', name: 'Sample', startDate: '2027-04-08', endDate: '2027-04-08' },
    trials: [
      { id: 'trial-1', date: '2027-04-08', name: 'Trial 1', trialNumber: '1', registryId: 'akc' },
    ],
    classes: [
      {
        id: 'class-1',
        trialId: 'trial-1',
        name: 'Interior Master',
        element: 'Interior',
        level: 'Master',
        section: null,
        classNumber: null,
        displayOrder: 1,
        judgeName: 'Jordan Avery',
        ringLabel: null,
        startTime: null,
        timeLimitSeconds: 60,
        timeLimitArea2Seconds: numAreas > 1 ? 90 : null,
        timeLimitArea3Seconds: numAreas > 2 ? 120 : null,
        numAreas,
        numHides: 4,
        distractionCount: 2,
      },
    ],
    entries: Array.from({ length: dogs }, (_, index) => entry(index + 1)),
  };
}

const scorePages = (dogs: number, scoreSheetLayout?: 'quarter') =>
  buildEmergencyPacketModel(input(dogs), { snapshotMarker: false, scoreSheetLayout }).pages.filter(
    page => page.kind === 'score-recording'
  );

/** Renders the score pages only, keeping every string and box the renderer draws. */
function draw(dogs: number, numAreas = 3) {
  const texts: string[] = [];
  const rects: Array<{ x: number; y: number; w: number; h: number }> = [];
  const lines: Array<{ x1: number; y1: number; x2: number }> = [];
  const sizes = new Map<string, number>();
  class Recorder extends jsPDF {
    constructor(options: ConstructorParameters<typeof jsPDF>[0]) {
      super(options);
      const text = this.text.bind(this);
      this.text = ((value: string | string[], ...rest: [number, number]) => {
        texts.push(...[value].flat());
        for (const item of [value].flat()) sizes.set(item, this.getFontSize());
        return text(value, ...rest);
      }) as typeof this.text;
      const rect = this.rect.bind(this);
      this.rect = ((x: number, y: number, w: number, h: number) => {
        rects.push({ x, y, w, h });
        return rect(x, y, w, h);
      }) as typeof this.rect;
      const line = this.line.bind(this);
      this.line = ((x1: number, y1: number, x2: number, y2: number) => {
        lines.push({ x1, y1, x2 });
        return line(x1, y1, x2, y2);
      }) as typeof this.line;
    }
  }
  const model = buildEmergencyPacketModel(input(dogs, numAreas), {
    snapshotMarker: false,
    scoreSheetLayout: 'quarter',
  });
  buildEmergencyTrialPacketPdf(
    { ...model, pages: model.pages.filter(page => page.kind === 'score-recording') },
    Recorder as never
  );
  return { texts, rects, lines, sizes };
}

describe('quarter score sheet (MYK9-3648)', () => {
  it('puts four dogs on a page, and leaves the full-width sheet at five', () => {
    expect(scorePages(9, 'quarter').map(page => page.entries.length)).toEqual([4, 4, 1]);
    expect(scorePages(9).map(page => page.entries.length)).toEqual([5, 4]);
    expect(scorePages(9).some(page => page.layout)).toBe(false);
  });

  it('prints every dog once with its armband, registration and times, and no total', () => {
    const { texts } = draw(5);
    for (let index = 1; index <= 5; index += 1) {
      expect(texts.filter(value => value === `DOG${index}`)).toHaveLength(1);
      expect(texts).toContain(String(100 + index));
      expect(texts).toContain(`SR0000000${index}`);
    }
    for (const label of ['Time 1', 'Time 2', 'Time 3']) {
      expect(texts.filter(value => value === label)).toHaveLength(5);
    }
    expect(texts).not.toContain('Total');
    expect(texts).not.toContain('Page 1 of 2');
  });

  it('writes each time on underlines, not in a box', () => {
    const one = draw(1, 1);
    const three = draw(1, 3);
    // Three underlines (MM, SS, TT) per area; more areas add no boxes (MYK9-3821).
    expect(three.lines.length - one.lines.length).toBe(6);
    expect(three.rects).toHaveLength(one.rects.length);
  });

  it('makes the class bigger than the form name (MYK9-3822)', () => {
    const { sizes } = draw(1);
    expect(sizes.get('Interior Master')).toBeGreaterThan(
      sizes.get('AKC Scent Work Scoresheet') ?? Number.MAX_VALUE
    );
  });

  it('prints one time for a one-area class', () => {
    const { texts } = draw(1, 1);
    expect(texts.filter(value => value === 'Time')).toHaveLength(1);
    expect(texts).not.toContain('Time 1');
    expect(texts).not.toContain('Total');
  });

  it('prints a time for each area of a two-area class, and no third', () => {
    const { texts } = draw(1, 2);
    expect(texts.filter(value => /^Time \d$/.test(value))).toEqual(['Time 1', 'Time 2']);
    expect(texts).not.toContain('Total');
  });

  it('names areas beyond the boxes it can hold rather than dropping them', () => {
    expect(draw(1, 7).texts).toContain('+3');
  });

  it('keeps every box inside its own quarter of the page', () => {
    const { rects } = draw(4, 5);
    expect(rects.length).toBeGreaterThan(0);
    for (const { x, y, w, h } of rects) {
      expect(Math.floor(x / (PAGE_WIDTH / 2))).toBe(Math.floor((x + w) / (PAGE_WIDTH / 2)));
      expect(Math.floor(y / (PAGE_HEIGHT / 2))).toBe(Math.floor((y + h) / (PAGE_HEIGHT / 2)));
    }
  });
});
