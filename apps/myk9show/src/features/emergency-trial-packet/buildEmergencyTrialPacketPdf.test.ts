import { PDFDocument, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import type { ReportEntry } from '@/lib/reports/types';
import {
  buildEmergencyPacketModel,
  SCORE_ROWS_CONTINUATION,
  SCORE_ROWS_FIRST_PAGE,
  splitPacketInputByTrialDay,
} from './emergencyTrialPacket';
import jsPDF from 'jspdf';
import {
  buildEmergencyTrialPacketPdf as buildEmergencyTrialPacketPdfWithCtor,
  CHECK_IN_COLUMNS,
  classHeaderMaxTableTop,
  layoutDetailLines,
  maxDetailLinesForKind,
  MAX_EMERGENCY_PACKET_BYTES,
  MIN_BLOCK_MARGIN_MM,
  PAGE_FOOTER_Y_MM,
  SCORE_BLOCK_HEIGHT_MM,
  TIME_LINE_Y_MM,
  TIME_WRITE_HEIGHT_MM,
  type JsPdfConstructor,
} from './buildEmergencyTrialPacketPdf';
// Exercise the APP binding, so these tests cover the same path the product
// uses rather than a hand-passed constructor.
import { renderEmergencyTrialPacketPdf as buildEmergencyTrialPacketPdf } from './renderPacketPdf';
import { resolveScoresheetConfig, SCORESHEET_CONFIGS } from './scoresheetConfig';
import { armbandSortKey, normalizePacketArmband } from './armband';
import type { EmergencyPacketClass, EmergencyPacketInput, EmergencyPacketPageKind } from './types';

function reportEntry(
  id: string,
  classId: string,
  trialId: string,
  armband: string | number,
  // Pass null to make run order NOT the discriminator, so a test about
  // armband ordering actually exercises the armband tiebreak instead of
  // silently asserting the run order it derived from the same value.
  runOrder?: number | null
): ReportEntry {
  // Accepts a number for the many numeric fixtures below and a string for the
  // suffixed ones (MYK9-243); run order follows the armband's sort key so a
  // "12A" fixture still lands beside 12.
  const label = normalizePacketArmband(armband);
  return {
    id,
    armband: label,
    breed: 'All-American Dog',
    callName: `Dog ${armband}`,
    checkInStatus: null,
    classId,
    finalPlacement: null,
    handler: `Handler ${armband}`,
    isScored: false,
    registrationNumber: `REG-${armband}`,
    resultText: null,
    runOrder: runOrder === undefined ? armbandSortKey(label) : runOrder,
    searchTimeSeconds: null,
    section: null,
    totalFaults: null,
    trialId,
  };
}

const fixture: EmergencyPacketInput = {
  generatedAt: '2026-10-01T23:00:00.000Z',
  show: {
    id: 'show-pdf',
    name: 'Prairie Fall Trial',
    clubName: 'Prairie Dog Club',
    organization: 'AKC',
    startDate: '2026-10-03',
    endDate: '2026-10-04',
  },
  trials: [
    { id: 't1', date: '2026-10-03', name: 'Saturday', trialNumber: '1', registryId: 'AKC' },
    { id: 't2', date: '2026-10-04', name: 'Sunday', trialNumber: '2', registryId: 'AKC' },
  ],
  classes: [
    {
      id: 'c1',
      trialId: 't1',
      name: 'Container Novice A',
      element: 'Container',
      level: 'Novice',
      section: 'A',
      classNumber: '101',
      displayOrder: 1,
      judgeName: 'Judge One',
      ringLabel: 'Ring 1',
      startTime: '08:00',
      timeLimitSeconds: 120,
      timeLimitArea2Seconds: null,
      timeLimitArea3Seconds: null,
      numAreas: null,
      numHides: null,
      distractionCount: null,
    },
    {
      id: 'c2',
      trialId: 't2',
      name: 'Interior Advanced',
      element: 'Interior',
      level: 'Advanced',
      section: null,
      classNumber: '201',
      displayOrder: 1,
      judgeName: 'Judge Two',
      ringLabel: 'Ring 2',
      startTime: '09:30',
      timeLimitSeconds: 180,
      timeLimitArea2Seconds: 120,
      timeLimitArea3Seconds: 90,
      numAreas: null,
      numHides: null,
      distractionCount: null,
    },
  ],
  entries: [
    reportEntry('e1', 'c1', 't1', 101),
    reportEntry('e2', 'c1', 't1', 102),
    reportEntry('e3', 'c2', 't2', 201),
  ],
};

/**
 * Read the text jsPDF actually drew.
 *
 * This suite previously asserted only page count, page size and title — none of
 * which can tell whether a field reached the paper. That blind spot is exactly
 * how the class time limit came to be read from the DB, mapped by the adapter,
 * carried in the type and rendered nowhere for the life of the feature
 * (MYK9-198 mock-trial-day audit). Content streams are Flate-compressed, so a
 * grep of the raw bytes finds nothing and silently passes; they have to be
 * decoded.
 */
/**
 * jsPDF writes text in WinAnsi, so an en dash is the single byte 0x96.
 *
 * Decoding that as UTF-8 yields U+FFFD, and `TextDecoder('windows-1252')`
 * DROPS it outright on this Node build — either way an assertion on real copy
 * ("2026-10-03–2026-10-04") fails while the PDF itself is perfectly correct.
 * Map the bytes explicitly rather than depend on which ICU data is present.
 */
const WINANSI_PUNCTUATION: Record<number, string> = {
  0x91: '\u2018',
  0x92: '\u2019',
  0x93: '\u201C',
  0x94: '\u201D',
  0x95: '\u2022',
  0x96: '\u2013',
  0x97: '\u2014',
};

function decodeWinAnsi(bytes: Uint8Array): string {
  let out = '';
  for (const byte of bytes) out += WINANSI_PUNCTUATION[byte] ?? String.fromCharCode(byte);
  return out;
}

async function extractPdfText(bytes: Uint8Array): Promise<string> {
  const pdf = await PDFDocument.load(bytes);
  const chunks: string[] = [];
  for (const page of pdf.getPages()) {
    const contents = page.node.Contents();
    if (!contents) continue;
    const streams = contents instanceof PDFRawStream ? [contents] : [];
    for (const stream of streams) {
      chunks.push(decodeWinAnsi(decodePDFRawStream(stream).decode()));
    }
  }
  // jsPDF emits show-text operators as `(literal) Tj`.
  return chunks.join('\n').replace(/\\\(/g, '(').replace(/\\\)/g, ')');
}

/**
 * Same decode as `extractPdfText`, scoped to ONE pdf-lib page index — needed
 * to prove a per-page header (like the armband range) carries THAT page's
 * own numbers rather than the whole class's, which `extractPdfText`'s
 * all-pages concatenation cannot distinguish.
 */
async function extractPdfTextForPage(bytes: Uint8Array, pageIndex: number): Promise<string> {
  const pdf = await PDFDocument.load(bytes);
  const page = pdf.getPages()[pageIndex];
  const contents = page.node.Contents();
  if (!contents) return '';
  const streams = contents instanceof PDFRawStream ? [contents] : [];
  const chunks = streams.map(stream => decodeWinAnsi(decodePDFRawStream(stream).decode()));
  return chunks.join('\n').replace(/\\\(/g, '(').replace(/\\\)/g, ')');
}

/**
 * Render exactly one page of the given kind and capture every string drawn
 * into it, synchronously — no PDF byte decode round-trip.
 *
 * `entryOverrides` merges into EVERY entry fixture (there are two, so a
 * long-value test cannot pass just because it happened to land on the row
 * the assertion forgot to check). `classOverrides` merges into the class
 * fixture; Task 3 does not need it, but Task 4's score-recording tests call
 * this with a third argument, so the signature is final now.
 */
function renderPageOfKind(
  kind: EmergencyPacketPageKind,
  entryOverrides: Partial<ReportEntry> & { notRunningLabel?: string } = {},
  classOverrides: Partial<EmergencyPacketClass> = {}
): { doc: Uint8Array; texts: string[] } {
  const input: EmergencyPacketInput = structuredClone(fixture) as EmergencyPacketInput;
  input.trials = [input.trials[0]];
  input.classes = [{ ...input.classes[0], ...classOverrides }];
  input.entries = [
    { ...reportEntry('e1', 'c1', 't1', 101), ...entryOverrides },
    { ...reportEntry('e2', 'c1', 't1', 102), ...entryOverrides },
  ];

  const model = buildEmergencyPacketModel(input);
  const targetPage = model.pages.find(candidate => candidate.kind === kind);
  if (!targetPage)
    throw new Error(`renderPageOfKind: no '${kind}' page was produced by the fixture`);

  const texts: string[] = [];
  // A constructor function that returns an object from `new` hands that
  // object back instead of `this` — this is what lets a real jsPDF instance
  // satisfy `JsPdfConstructor` while every `.text()` call is intercepted.
  const RecordingJsPdf = function (options: ConstructorParameters<typeof jsPDF>[0]) {
    const real = new jsPDF(options);
    const originalText = real.text.bind(real);
    (real as unknown as { text: typeof real.text }).text = ((
      text: Parameters<typeof real.text>[0],
      x: Parameters<typeof real.text>[1],
      y: Parameters<typeof real.text>[2],
      opts?: Parameters<typeof real.text>[3]
    ) => {
      for (const value of Array.isArray(text) ? text : [text]) texts.push(value);
      return originalText(text, x, y, opts);
    }) as typeof real.text;
    return real;
  } as unknown as JsPdfConstructor;

  const doc = buildEmergencyTrialPacketPdfWithCtor(
    { ...model, pages: [{ ...targetPage, pageNumber: 1 }] },
    RecordingJsPdf
  );
  return { doc, texts };
}

/**
 * Render exactly one score-recording block (one entry, so there is no second
 * block to confuse the measurement with) and return the greatest y any
 * element reached, minus the block's own start y.
 *
 * The block's own outer frame (`doc.rect(LEFT, y, RIGHT-LEFT, SCORE_BLOCK_HEIGHT_MM)`)
 * is excluded from the "greatest y reached" measurement — its own bottom edge
 * is BY DEFINITION `SCORE_BLOCK_HEIGHT_MM` below the start, so including it
 * would make this function return that constant no matter what the block's
 * actual content does, which is exactly the vacuous-test shape the mutation
 * check below exists to catch. The frame IS still used to find the block's
 * start y (it is the first wide rect drawn at the left margin).
 */
function blockExtent(classOverrides: Partial<EmergencyPacketClass> = {}): number {
  const input: EmergencyPacketInput = structuredClone(fixture) as EmergencyPacketInput;
  input.trials = [input.trials[0]];
  input.classes = [{ ...input.classes[0], ...classOverrides }];
  input.entries = [reportEntry('e1', 'c1', 't1', 101)];

  const model = buildEmergencyPacketModel(input);
  const targetPage = model.pages.find(candidate => candidate.kind === 'score-recording');
  if (!targetPage) throw new Error('blockExtent: no score-recording page was produced');

  let blockStartY: number | null = null;
  let maxY = 0;
  // The page header/footer (`addPageFrame`) draws BEFORE the block, including
  // a footer fixed at `PAGE_HEIGHT - 8` — a y far larger than anything the
  // block itself draws. Only track calls that happen once the block's own
  // frame has been seen, so the footer (and title, drawn before the block
  // too) cannot inflate the measurement.
  const track = (y: number) => {
    if (blockStartY !== null && y > maxY) maxY = y;
  };
  const isBlockFrame = (x: number, w: number) => x === 14 && w > 100;

  const RecordingJsPdf = function (options: ConstructorParameters<typeof jsPDF>[0]) {
    const real = new jsPDF(options);

    const originalRect = real.rect.bind(real);
    (real as unknown as { rect: typeof real.rect }).rect = ((
      x: number,
      y: number,
      w: number,
      h: number,
      style?: string
    ) => {
      if (isBlockFrame(x, w)) {
        if (blockStartY === null) blockStartY = y;
      } else {
        track(y + h);
      }
      return originalRect(x, y, w, h, style);
    }) as typeof real.rect;

    const originalText = real.text.bind(real);
    (real as unknown as { text: typeof real.text }).text = ((
      text: Parameters<typeof real.text>[0],
      x: Parameters<typeof real.text>[1],
      y: Parameters<typeof real.text>[2],
      opts?: Parameters<typeof real.text>[3]
    ) => {
      track(y);
      return originalText(text, x, y, opts);
    }) as typeof real.text;

    return real;
  } as unknown as JsPdfConstructor;

  buildEmergencyTrialPacketPdfWithCtor(
    { ...model, pages: [{ ...targetPage, pageNumber: 1 }] },
    RecordingJsPdf
  );

  if (blockStartY === null) throw new Error('blockExtent: block start (outer frame) not found');
  return maxY - blockStartY;
}

/** Every box drawn inside one dog's block, `y` relative to the block's top. */
function blockRects(numAreas: number): Array<{ x: number; y: number; w: number; h: number }> {
  const rects: Array<{ x: number; y: number; w: number; h: number }> = [];
  const input: EmergencyPacketInput = structuredClone(fixture) as EmergencyPacketInput;
  input.trials = [input.trials[0]];
  input.classes = [{ ...input.classes[0], numAreas }];
  input.entries = [reportEntry('e1', 'c1', 't1', 101)];
  const model = buildEmergencyPacketModel(input);
  const page = model.pages.find(candidate => candidate.kind === 'score-recording');
  if (!page) throw new Error('blockRects: no score-recording page was produced');

  const RecordingJsPdf = function (options: ConstructorParameters<typeof jsPDF>[0]) {
    const real = new jsPDF(options);
    const originalRect = real.rect.bind(real);
    (real as unknown as { rect: typeof real.rect }).rect = ((
      x: number,
      y: number,
      w: number,
      h: number,
      style?: string
    ) => {
      rects.push({ x, y, w, h });
      return originalRect(x, y, w, h, style);
    }) as typeof real.rect;
    return real;
  } as unknown as JsPdfConstructor;

  buildEmergencyTrialPacketPdfWithCtor({ ...model, pages: [page] }, RecordingJsPdf);

  const blockTop = rects.find(rect => rect.x === 14 && rect.w > 100)?.y;
  if (blockTop === undefined) throw new Error('blockRects: block frame not found');
  return rects
    .filter(rect => !(rect.x === 14 && rect.w > 100))
    .map(rect => ({ ...rect, y: rect.y - blockTop }));
}

/** The time underlines drawn inside one dog's block, `y` relative to the block's top. */
function timeLines(numAreas: number): Array<{ x1: number; x2: number; y: number }> {
  const lines: Array<{ x1: number; x2: number; y: number }> = [];
  let blockTop: number | undefined;
  const input: EmergencyPacketInput = structuredClone(fixture) as EmergencyPacketInput;
  input.trials = [input.trials[0]];
  input.classes = [{ ...input.classes[0], numAreas }];
  input.entries = [reportEntry('e1', 'c1', 't1', 101)];
  const model = buildEmergencyPacketModel(input);
  const page = model.pages.find(candidate => candidate.kind === 'score-recording');
  if (!page) throw new Error('timeLines: no score-recording page was produced');

  const RecordingJsPdf = function (options: ConstructorParameters<typeof jsPDF>[0]) {
    const real = new jsPDF(options);
    const originalRect = real.rect.bind(real);
    (real as unknown as { rect: typeof real.rect }).rect = ((
      x: number,
      y: number,
      w: number,
      h: number,
      style?: string
    ) => {
      if (x === 14 && w > 100) blockTop ??= y;
      return originalRect(x, y, w, h, style);
    }) as typeof real.rect;
    const originalLine = real.line.bind(real);
    (real as unknown as { line: typeof real.line }).line = ((
      x1: number,
      y1: number,
      x2: number,
      y2: number
    ) => {
      if (blockTop !== undefined) lines.push({ x1, x2, y: y1 - blockTop });
      return originalLine(x1, y1, x2, y2);
    }) as typeof real.line;
    return real;
  } as unknown as JsPdfConstructor;

  buildEmergencyTrialPacketPdfWithCtor({ ...model, pages: [page] }, RecordingJsPdf);
  return lines;
}

function checkInColumnGeometry() {
  return {
    columnStarts: CHECK_IN_COLUMNS.map(column => column.x),
    columnWidths: CHECK_IN_COLUMNS.map(column => column.width),
  };
}

describe('buildEmergencyTrialPacketPdf', () => {
  it('prints a dog that will not run with its status and no order on the check-in sheet (MYK9-2387)', () => {
    const { texts } = renderPageOfKind('check-in', {
      armband: '301',
      runOrder: null,
      notRunningLabel: 'Withdrawn',
    });
    expect(texts).toContain('Withdrawn');
    expect(texts).toContain('301');
  });

  it('says no dogs are running on the scoresheet of a class where every dog sits out (MYK9-2387)', () => {
    const { texts } = renderPageOfKind('score-recording', {
      runOrder: null,
      notRunningLabel: 'Pending',
    });
    expect(texts).toContain('No dogs are running in this class yet.');
  });

  it.each(['', 'TBD'])(
    'prints Judge to be announced, not TBD, for a class with judge %j (MYK9-2377)',
    judgeName => {
      const { texts } = renderPageOfKind('check-in', {}, { judgeName });
      expect(texts.join(' ')).toContain('Judge to be announced');
      expect(texts.join(' ')).not.toMatch(/TBD|Judge: Judge/);
    }
  );

  it.each(['123456', '123457', '123456789', '123456780'])(
    'prints the whole check-in armband %s rather than truncating it',
    armband => {
      const { texts } = renderPageOfKind('check-in', { armband });
      expect(texts).toContain(armband);
    }
  );

  it('prints the six check-in columns', () => {
    const { doc, texts } = renderPageOfKind('check-in');
    for (const header of ['Gate', 'Order', 'Armband', 'Call Name', 'Breed', 'Handler']) {
      expect(texts, header).toContain(header);
    }
    for (const dropped of ['Reg #', 'Pull / Move / Note']) {
      expect(texts, dropped).not.toContain(dropped);
    }
    expect(doc).toBeDefined();
  });

  it('keeps every check-in column inside the printable width', () => {
    // jsPDF does not reflow. A column that starts past RIGHT is drawn off-page
    // and simply never appears on paper.
    const { columnStarts, columnWidths } = checkInColumnGeometry();
    const last = columnStarts.length - 1;
    expect(columnStarts[0]).toBeGreaterThanOrEqual(14);
    expect(columnStarts[last] + columnWidths[last]).toBeLessThanOrEqual(215.9 - 14);
  });

  it('prints a full-length handler name and call name whole on the check-in sheet', () => {
    // A person's full name runs longer than a dog's call name, so Handler takes
    // the width Call Name does not need (owner request, 2026-10-21).
    const handler = 'Anqunetta Matthews-Lee';
    const callName = 'Glory Joy';
    const { texts } = renderPageOfKind('check-in', { handler, callName });
    expect(texts).toContain(handler);
    expect(texts).toContain(callName);
  });

  // Every text column, not just breed. Guarding one field and leaving the
  // other six is the same bug with better odds.
  it.each([
    ['breed', 'Nederlandse Kooikerhondje Extremely Long Registered Breed Name'],
    ['callName', 'Bartholomew Fitzgerald Wellington The Third Of Somewhere'],
    ['handler', 'Anastasia Konstantinopoulos-Wetherbottom'],
  ])('truncates an overlong %s rather than overprinting the next column', (field, value) => {
    const { texts } = renderPageOfKind('check-in', { [field]: value });
    // A bare `value.startsWith(text.slice(0, 8))` is vacuously true for `text
    // === ''` (`startsWith('')` is always true), and every check-in row has
    // an empty ruled gate cell that sorts ahead of every other
    // field in `texts` — so the naive predicate matches the empty gate cell
    // before ever reaching the field under test, and the assertion below
    // passes whether or not truncation happened. Require a real, non-empty
    // prefix match instead.
    const printed = texts.find(text => text.length > 0 && value.startsWith(text.slice(0, 8)));
    expect(printed, `${field} was not printed at all`).toBeDefined();
    expect(printed!.length).toBeLessThan(value.length);
  });

  it('creates one bounded vector PDF page for every modeled paper page', async () => {
    const model = buildEmergencyPacketModel(fixture);
    const bytes = buildEmergencyTrialPacketPdf(model);
    const pdf = await PDFDocument.load(bytes);

    expect(new TextDecoder().decode(bytes.slice(0, 4))).toBe('%PDF');
    expect(pdf.getPageCount()).toBe(model.pages.length);
    for (const page of pdf.getPages()) {
      expect(page.getSize()).toEqual({ width: 612, height: 792 });
    }
    expect(pdf.getTitle()).toBe('Prairie Fall Trial — Before-trial Packet');
    expect(bytes.byteLength).toBeLessThanOrEqual(MAX_EMERGENCY_PACKET_BYTES);
  });

  /**
   * Whole-branch review finding #7. The emergency packet keeps the red
   * "SNAPSHOT — NOT LIVE" banner and the emergency-packet PDF title; a
   * Reports-originated model (`snapshotMarker: false`) must show neither —
   * a check-in sheet printed on a normal working day is not a stale
   * degraded-mode snapshot, and telling a gate steward it might be is worse
   * than printing nothing at all.
   */
  describe('snapshotMarker suppression', () => {
    it('keeps the snapshot banner and emergency titling for the actual packet', async () => {
      const model = buildEmergencyPacketModel(fixture);
      const bytes = buildEmergencyTrialPacketPdf(model);
      const pdf = await PDFDocument.load(bytes);
      const text = await extractPdfText(bytes);

      expect(pdf.getTitle()).toBe('Prairie Fall Trial — Before-trial Packet');
      expect(text).toContain('SNAPSHOT — NOT LIVE');
    });

    it('suppresses the snapshot banner and emergency titling for a Reports-originated model', async () => {
      const model = buildEmergencyPacketModel(fixture, { snapshotMarker: false });
      const bytes = buildEmergencyTrialPacketPdf(model);
      const pdf = await PDFDocument.load(bytes);
      const text = await extractPdfText(bytes);

      expect(pdf.getTitle()).toBe('Prairie Fall Trial');
      expect(pdf.getTitle()).not.toContain('Before-trial Packet');
      expect(text).not.toContain('SNAPSHOT — NOT LIVE');
      // Everything else about the page (identity, dates) still prints —
      // only the marker and titling are suppressed.
      expect(text).toContain('Container Novice A');
    });
  });

  it('prints the class maximum on the pages a judge writes on', async () => {
    const model = buildEmergencyPacketModel(fixture);
    const text = await extractPdfText(buildEmergencyTrialPacketPdf(model));

    // Single-area class.
    expect(text).toContain('Max time 2:00');
    // Multi-area class: a sheet showing only area 1 is wrong at areas 2 and 3.
    expect(text).toContain('Area 1 3:00');
    expect(text).toContain('Area 2 2:00');
    expect(text).toContain('Area 3 1:30');
  });

  it('wraps rather than clips when the detail line overflows', async () => {
    // The time limit sits LAST on that line, so truncating it away is the
    // failure mode that matters: a long class name must not cost the judge the
    // one number the ring runs on.
    // `classLabel` builds from element/level/section and the judge name — NOT
    // from `name` — so overflow has to be forced through the fields that
    // actually reach the line.
    const long = structuredClone(fixture) as EmergencyPacketInput;
    long.classes[1].element = 'Interior and Exterior Combined Championship';
    long.classes[1].level = 'Advanced Qualifying Round';
    long.classes[1].judgeName = 'Alexandra Featherstonehaugh-Willoughby';
    const text = await extractPdfText(
      buildEmergencyTrialPacketPdf(buildEmergencyPacketModel(long))
    );

    expect(text).toContain('Area 3 1:30');
    expect(text).not.toContain('...');
  });

  describe('layoutDetailLines', () => {
    // Row batching is fixed in the model, so a taller header eats the table's
    // space rather than repaginating. The header therefore has to be bounded.
    const doc = () => new jsPDF({ unit: 'mm', format: 'letter' });
    const absurd = 'Interior and Exterior Combined Championship Qualifying Round'.repeat(12);

    it('never exceeds the height the fixed row batches leave room for', () => {
      expect(layoutDetailLines(doc(), [absurd], 'Max time 3:00').length).toBeLessThanOrEqual(4);
      expect(
        layoutDetailLines(doc(), [absurd], `Max time — ${'Area 1 3:00 · '.repeat(10)}`).length
      ).toBeLessThanOrEqual(4);
    });

    it('truncates identity rather than the time limit', () => {
      const lines = layoutDetailLines(doc(), [absurd], 'Max time 3:00');
      expect(lines.at(-1)).toBe('Max time 3:00');
      expect(lines.some(line => line.endsWith('...'))).toBe(true);
    });

    it('gives the catalog exactly one line and the other plain pages four', () => {
      // The catalog's 24-row batch already ends at 267mm against a 271.4mm
      // footer, so a second line overlaps it. Pin the mapping, not the comment.
      expect(maxDetailLinesForKind('catalog')).toBe(1);
      expect(maxDetailLinesForKind('certification')).toBe(4);
      expect(maxDetailLinesForKind('transcription')).toBe(4);
    });

    it('holds a catalog header to one line, whatever the trial is called', () => {
      // A 24-row catalog already ends at 267mm against a 271.4mm footer, so a
      // second header line overlaps it. A trial with a long name and no trial
      // number is the way that happens.
      expect(layoutDetailLines(doc(), [absurd], undefined, 1)).toHaveLength(1);
    });

    it('leaves a short header untouched', () => {
      expect(layoutDetailLines(doc(), ['Trial 1', '2026-10-03'], 'Max time 2:00')).toEqual([
        'Trial 1 · 2026-10-03',
        'Max time 2:00',
      ]);
    });
  });

  it('keeps a long trial name from pushing the catalog table into the footer', async () => {
    const long = structuredClone(fixture) as EmergencyPacketInput;
    // No trial number, so `trialLabel` falls back to the name.
    long.trials[0].trialNumber = '';
    long.trials[0].name =
      'The Greater Prairie Regional Autumn Scent Work Championship and Qualifying Trial';
    const model = buildEmergencyPacketModel(long);
    const bytes = buildEmergencyTrialPacketPdf(model);

    // Renders, stays one page per modeled page, and the trial identity is
    // present rather than dropped outright.
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(model.pages.length);
    const text = await extractPdfText(bytes);
    expect(text).toContain('The Greater Prairie');
  });

  /**
   * Ring is sport-dependent. Scent work — the only sport modeled today — does
   * not use rings, and nothing in the schema persists one, so "Ring unassigned"
   * appeared on every page of every packet. It does not read as neutral: it
   * reads as a forgotten setting, and sends a secretary looking for a control
   * that does not exist. Print where a class runs only when that is known.
   */
  it('says nothing about a ring when the sport does not use one', async () => {
    const ringless = structuredClone(fixture) as EmergencyPacketInput;
    for (const cls of ringless.classes) cls.ringLabel = null;
    const text = await extractPdfText(
      buildEmergencyTrialPacketPdf(buildEmergencyPacketModel(ringless))
    );

    expect(text).not.toContain('Ring unassigned');
    expect(text).not.toContain('Ring');
    // The identity that actually reassembles a dropped stack is still there.
    expect(text).toContain('Container Novice A');
  });

  it('prints a show name that contains an ISO-looking date verbatim in the footer', async () => {
    const named = structuredClone(fixture) as EmergencyPacketInput;
    named.show.name = 'Fall Classic 2027-01-07';
    const text = await extractPdfText(
      buildEmergencyTrialPacketPdf(buildEmergencyPacketModel(named))
    );
    // The footer itself: show name verbatim, then the trial date as M/D/YYYY.
    expect(text).toContain('Fall Classic 2027-01-07 · 10/3/2026');
  });

  it('still prints the ring for a sport that has one', async () => {
    const text = await extractPdfText(
      buildEmergencyTrialPacketPdf(buildEmergencyPacketModel(fixture))
    );
    expect(text).toContain('Ring 1');
    expect(text).toContain('Ring 2');
  });

  /**
   * MYK9-228. The fixture runs two trials on two different days. Split by day,
   * each packet must stand alone: its own cover naming its own date, and only
   * its own trial inside. A cover that still said "2026-10-03–2026-10-04"
   * would leave two evenings' stacks indistinguishable at a glance.
   */
  describe('per-day packets', () => {
    it('names its own day and its own trials on the cover', async () => {
      const days = splitPacketInputByTrialDay(fixture);
      expect(days.map(day => day.trialDate)).toEqual(['2026-10-03', '2026-10-04']);

      const saturday = await extractPdfText(
        buildEmergencyTrialPacketPdf(buildEmergencyPacketModel(days[0].input))
      );
      expect(saturday).toContain('This packet covers: 10/3/2026');
      expect(saturday).not.toContain('2026-10-03');
      expect(saturday).toContain('Trials in this packet:');
      expect(saturday).toContain('• Saturday');
      expect(saturday).not.toContain('Sunday');
      expect(saturday).not.toContain('10/4/2026');
    });

    it('still prints the whole-show span when the packet holds every day', async () => {
      const text = await extractPdfText(
        buildEmergencyTrialPacketPdf(buildEmergencyPacketModel(fixture))
      );
      expect(text).toContain('This packet covers: 10/3/2026–10/4/2026');
    });

    it('never drops a trial name silently, however many a day holds', async () => {
      // A cover that omits a trial fails at the one job it has. Past the line
      // budget it must SAY how many are missing.
      const busy = structuredClone(fixture) as EmergencyPacketInput;
      busy.trials = Array.from({ length: 7 }, (_, i) => ({
        id: `t${i}`,
        date: '2026-10-03',
        name: `Trial Number ${i}`,
        trialNumber: String(i),
        registryId: 'AKC',
      }));
      busy.classes = busy.classes.map(c => ({ ...c, trialId: 't0' }));
      busy.entries = busy.entries.map(e => ({ ...e, trialId: 't0', classId: busy.classes[0].id }));

      const text = await extractPdfText(
        buildEmergencyTrialPacketPdf(buildEmergencyPacketModel(busy))
      );
      expect(text).toContain('+4 more');
      expect(text).toContain('see the trial sections inside');
    });
  });
});

describe('scoresheet per-dog block', () => {
  it('prints only the Q and ABS result boxes', () => {
    const { texts } = renderPageOfKind('score-recording');
    for (const state of ['Q', 'ABS']) {
      expect(texts).toContain(state);
    }
  });

  it('prints no place field', () => {
    // NQ and EX are recorded by checking a reason, so the sheet has no
    // NQ/EX result boxes and no Place line.
    const { texts } = renderPageOfKind('score-recording');
    expect(texts.some(text => text.startsWith('Place'))).toBe(false);
  });

  it('prints the registry reason lists, not a hard-coded set', () => {
    const { texts } = renderPageOfKind('score-recording', {}, { registryId: 'akc' });
    for (const reason of resolveScoresheetConfig('akc').nqReasons) {
      expect(texts).toContain(reason);
    }
  });

  it('prints the three fault counters as tallies', () => {
    const { texts } = renderPageOfKind('score-recording');
    for (const fault of ['Handler Error', 'Safety Concern', 'Mild Disruption']) {
      expect(texts).toContain(fault);
    }
  });

  it('prints MM/SS/TT on every dog block for a single-area class', () => {
    // renderPageOfKind always renders 2 dogs on the page. Every block relabels
    // its own time rows — a judge working down the column, or a page
    // separated from the rest of the packet, must not have to look back to a
    // "header" block to know which box is which (round 1 finding #2).
    const { texts } = renderPageOfKind('score-recording', {}, { numAreas: 1 });
    expect(texts.filter(text => text === 'MM')).toHaveLength(2);
    expect(texts.filter(text => text === 'SS')).toHaveLength(2);
    expect(texts.filter(text => text === 'TT')).toHaveLength(2);
    expect(texts).not.toContain('A2');
  });

  it('prints every area on every dog block and no total (MYK9-3821)', () => {
    const { texts } = renderPageOfKind('score-recording', {}, { numAreas: 3 });
    for (const label of ['A1', 'A2', 'A3']) {
      expect(texts.filter(text => text === label)).toHaveLength(2);
    }
    expect(texts).not.toContain('Total');
  });

  /**
   * Whole-branch review finding #6: `resolveAreaCount` clamps to `MAX_AREAS`
   * (10), and the time column drew `areaCount + 1` rows unconditionally — at
   * 6 areas the `Total` box lands 6.5mm INTO the next dog's block. Drive
   * `numAreas` past the point where all rows would fit and prove the block
   * stays bounded regardless.
   */
  it('keeps a large area count from overflowing the block, via a visible overflow marker', () => {
    for (const numAreas of [5, 6, 10]) {
      expect(blockExtent({ numAreas }), `numAreas=${numAreas}`).toBeLessThanOrEqual(
        SCORE_BLOCK_HEIGHT_MM
      );
    }
    const { texts } = renderPageOfKind('score-recording', {}, { numAreas: 6 });
    // Every area up to the row budget still gets its own box...
    for (const label of ['A1', 'A2', 'A3']) {
      expect(texts.filter(text => text === label)).toHaveLength(2);
    }
    // ...and the ones that don't fit are named, not silently dropped.
    expect(texts.filter(text => text === '+3')).toHaveLength(2);
    expect(texts).not.toContain('Total');
    expect(texts).not.toContain('A4');
  });

  it.each([
    { numAreas: 1, widths: [10, 14, 14] },
    // Two areas each get a whole time at full size.
    { numAreas: 2, widths: [8.7, 12.2, 12.2] },
    // Three areas share the width the total used to take.
    { numAreas: 3, widths: [7.8, 10.9, 10.9] },
  ])(
    'writes a $numAreas-area time on underlines, not in boxes, at the bottom left',
    ({ numAreas, widths }) => {
      const lines = timeLines(numAreas);

      expect(lines).toHaveLength(3 * numAreas);
      expect(lines.slice(0, 3).map(line => Math.round((line.x2 - line.x1) * 10) / 10)).toEqual(
        widths
      );
      expect(new Set(lines.map(line => Math.round(line.y * 10)))).toEqual(
        new Set([TIME_LINE_Y_MM * 10])
      );
      expect(lines[0]?.x1).toBe(16);
      for (const line of lines) expect(line.x2).toBeLessThanOrEqual(134);
      // No box is left around any time: the only boxes are the three fault tallies.
      expect(blockRects(numAreas)).toHaveLength(3);
      // At least as much writing height as the 11mm boxes this replaced.
      expect(TIME_WRITE_HEIGHT_MM).toBeGreaterThanOrEqual(11);
    }
  );

  it.each([1, 2, 3, 6])(
    'keeps the fault tallies clear of the %i-area time row and its labels',
    numAreas => {
      const rowTop = TIME_LINE_Y_MM - TIME_WRITE_HEIGHT_MM;
      const rowRight = Math.max(...timeLines(numAreas).map(line => line.x2));
      const tallies = blockRects(numAreas);

      expect(tallies).toHaveLength(3);
      for (const tally of tallies) {
        expect(tally.y + tally.h <= rowTop || tally.x >= rowRight).toBe(true);
      }
    }
  );

  it.each([
    // One area: one time, separated between its MM, SS and TT boxes.
    [1, 1],
    // Three areas: every area carries its own separators.
    [3, 3],
  ])('prints the time separators on every dog block for a %i-area class', (numAreas, times) => {
    const { texts } = renderPageOfKind('score-recording', {}, { numAreas });
    const dogs = 2;
    expect(texts.filter(text => text === ':')).toHaveLength(times * dogs);
    expect(texts.filter(text => text === '.')).toHaveLength(times * dogs);
  });

  it('keeps the multi-area time row inside the block height', () => {
    // The time boxes must fit the height the reason lists already set, or
    // pagination silently overflows for 3-area classes only.
    const single = blockExtent({ numAreas: 1 });
    const multi = blockExtent({ numAreas: 3 });
    expect(multi).toBeLessThanOrEqual(SCORE_BLOCK_HEIGHT_MM);
    expect(single).toBeLessThanOrEqual(SCORE_BLOCK_HEIGHT_MM);
  });

  it(`keeps at least ${MIN_BLOCK_MARGIN_MM}mm of margin below SCORE_BLOCK_HEIGHT_MM today`, () => {
    // The real risk isn't today's content — it's a registry config gaining a
    // 6th reason, or a font-metric shift, silently overflowing into the next
    // block (round 1 finding #4). This asserts today's margin is safe; the
    // next test proves the assertion is actually sensitive to that risk.
    const margin = SCORE_BLOCK_HEIGHT_MM - blockExtent();
    expect(margin).toBeGreaterThanOrEqual(MIN_BLOCK_MARGIN_MM);
  });

  it('would violate the margin guard if a registry gained a 6th NQ reason', () => {
    // Mutates the LIVE, shared SCORESHEET_CONFIGS object (not a mock/spy) for
    // the duration of this one test, restored in `finally` so no other test —
    // including a shuffled run — can observe the mutated list.
    const akcConfig = SCORESHEET_CONFIGS.akc as unknown as { nqReasons: string[] };
    const originalNqReasons = akcConfig.nqReasons;
    akcConfig.nqReasons = [...originalNqReasons, 'Extra Overflow Reason'];
    try {
      const margin = SCORE_BLOCK_HEIGHT_MM - blockExtent({ registryId: 'akc' });
      expect(margin).toBeLessThan(MIN_BLOCK_MARGIN_MM);
    } finally {
      akcConfig.nqReasons = originalNqReasons;
    }
  });

  it('renders the registry-specific scoresheet title, not a hard-coded one', () => {
    // `orgTitle` was previously computed and never drawn anywhere — dead
    // config surface (round 1 finding #3). Rendering it as the page title
    // also gives the registry-reasons test above real per-registry surface:
    // a renderer that silently fell back to the generic config would now
    // fail THIS assertion even on today's identical reason lists.
    const { texts } = renderPageOfKind('score-recording', {}, { registryId: 'akc' });
    expect(texts).toContain(`${resolveScoresheetConfig('akc').orgTitle} Scoresheet`);
  });

  it('prints hides and distractions on the class header when configured', () => {
    const { texts } = renderPageOfKind('score-recording', {}, { numHides: 3, distractionCount: 2 });
    expect(texts.some(text => text.includes('Hides: 3'))).toBe(true);
    expect(texts.some(text => text.includes('Distractions: 2'))).toBe(true);
  });

  it('prints neither hides nor distractions when not configured', () => {
    const { texts } = renderPageOfKind(
      'score-recording',
      {},
      { numHides: null, distractionCount: null }
    );
    expect(texts.some(text => text.includes('Hides:'))).toBe(false);
    expect(texts.some(text => text.includes('Distractions:'))).toBe(false);
  });

  /**
   * Whole-branch review finding #1: breed, reg # and handler used to share
   * ONE 51mm line at 7pt. `Labrador Retriever · SR12345601 · Jennifer
   * Martinez` measures 57.7mm — past the region's ~51mm budget — so
   * `fitTextToWidth` silently ate the tail, usually the handler. Drive a
   * long breed AND a long handler through the same block and assert BOTH
   * still print identifiably (not merely "something truncated survived").
   */
  it('prints a long breed and a long handler both identifiably, not truncated into each other', () => {
    const longBreed = 'Nederlandse Kooikerhondje Extremely Long Registered Breed Name';
    const longHandler = 'Anastasia Konstantinopoulos-Wetherbottom Featherstonehaugh';
    const { texts } = renderPageOfKind('score-recording', {
      breed: longBreed,
      handler: longHandler,
      registrationNumber: 'SR-99999999-XX',
    });

    // Every one of the two fields must have its OWN printed line whose
    // non-empty prefix genuinely matches that field's own value — a bare
    // `startsWith` against the whole `texts` array is vacuous if a single
    // merged (and truncated) line happened to start with the breed.
    const breedLine = texts.find(text => text.length > 0 && longBreed.startsWith(text.slice(0, 8)));
    const handlerLine = texts.find(
      text => text.length > 0 && longHandler.startsWith(text.slice(0, 8))
    );
    expect(breedLine, 'breed was not printed at all').toBeDefined();
    expect(handlerLine, 'handler was not printed at all').toBeDefined();
    // They must be genuinely separate strings jsPDF drew — proof the fix put
    // them on their own lines rather than one truncating over the other.
    expect(breedLine).not.toBe(handlerLine);
    // Still truncated (never overprinted) since these values also overflow
    // their own single line at this width.
    expect(breedLine!.length).toBeLessThan(longBreed.length);
    expect(handlerLine!.length).toBeLessThan(longHandler.length);
  });

  it('prints the armband range for the entries on this page', () => {
    // renderPageOfKind always renders exactly 2 dogs, armbands 101 and 102.
    // The header is one wrapped line at this length, not a separate array
    // entry, so search substrings the same way the hides/distractions
    // assertions above do.
    const { texts } = renderPageOfKind('score-recording');
    expect(texts.some(text => text.includes('Armbands 101\u2013102'))).toBe(true);
  });

  it('prints a single armband, not a range, for a one-dog page', () => {
    const input: EmergencyPacketInput = structuredClone(fixture) as EmergencyPacketInput;
    input.trials = [input.trials[0]];
    input.classes = [input.classes[0]];
    input.entries = [reportEntry('solo', 'c1', 't1', 150)];
    const model = buildEmergencyPacketModel(input);
    const scorePage = model.pages.find(page => page.kind === 'score-recording');
    if (!scorePage) throw new Error('expected a score-recording page');

    const capturedTexts: string[] = [];
    const RecordingJsPdf = function (options: ConstructorParameters<typeof jsPDF>[0]) {
      const real = new jsPDF(options);
      const originalText = real.text.bind(real);
      (real as unknown as { text: typeof real.text }).text = ((
        text: Parameters<typeof real.text>[0],
        x: Parameters<typeof real.text>[1],
        y: Parameters<typeof real.text>[2],
        opts?: Parameters<typeof real.text>[3]
      ) => {
        for (const value of Array.isArray(text) ? text : [text]) capturedTexts.push(value);
        return originalText(text, x, y, opts);
      }) as typeof real.text;
      return real;
    } as unknown as JsPdfConstructor;

    buildEmergencyTrialPacketPdfWithCtor(
      { ...model, pages: [{ ...scorePage, pageNumber: 1 }] },
      RecordingJsPdf
    );

    expect(capturedTexts.some(text => text.includes('Armband 150'))).toBe(true);
    expect(capturedTexts.some(text => text.includes('Armbands'))).toBe(false);
  });

  /**
   * Codex review of PR #1773: both producers collapse an unassigned or
   * suffixed armband to the sentinel 0 -- the RPC's `ELSE 0` for anything
   * failing `^[0-9]{1,9}$`, and `mapDbEntryToReportEntry`'s `?? 0`. The ROW
   * for such a dog correctly prints an em dash, so a raw Math.min over the
   * page put a number on the header that no dog on it wears.
   */
  function capturedTextsForEntries(entries: ReportEntry[]): string[] {
    const input: EmergencyPacketInput = structuredClone(fixture) as EmergencyPacketInput;
    input.trials = [input.trials[0]];
    input.classes = [input.classes[0]];
    input.entries = entries;
    const model = buildEmergencyPacketModel(input);
    const scorePage = model.pages.find(page => page.kind === 'score-recording');
    if (!scorePage) throw new Error('expected a score-recording page');

    const captured: string[] = [];
    const RecordingJsPdf = function (options: ConstructorParameters<typeof jsPDF>[0]) {
      const real = new jsPDF(options);
      const originalText = real.text.bind(real);
      (real as unknown as { text: typeof real.text }).text = ((
        text: Parameters<typeof real.text>[0],
        x: Parameters<typeof real.text>[1],
        y: Parameters<typeof real.text>[2],
        opts?: Parameters<typeof real.text>[3]
      ) => {
        for (const value of Array.isArray(text) ? text : [text]) captured.push(value);
        return originalText(text, x, y, opts);
      }) as typeof real.text;
      return real;
    } as unknown as JsPdfConstructor;

    buildEmergencyTrialPacketPdfWithCtor(
      { ...model, pages: [{ ...scorePage, pageNumber: 1 }] },
      RecordingJsPdf
    );
    return captured;
  }

  it('excludes unassigned armbands from the page range', () => {
    const texts = capturedTextsForEntries([
      reportEntry('unassigned', 'c1', 't1', 0),
      reportEntry('low', 'c1', 't1', 104),
      reportEntry('high', 'c1', 't1', 112),
    ]);

    expect(texts.some(text => text.includes('Armbands 104\u2013112'))).toBe(true);
    // The sentinel must never reach the header: "Armbands 0-112" labels the
    // sheet with a number no dog on it wears.
    expect(texts.some(text => text.includes('Armbands 0'))).toBe(false);
    // ...while the ROW for that dog still shows it is unassigned.
    expect(texts.some(text => text.includes('#\u2014'))).toBe(true);
  });

  /**
   * MYK9-243. A suffixed armband ("12A") is a real thing a show issues when a
   * dog is added beside an existing number. The RPC used to cast to int and
   * map it to 0, and the page then printed `#0` -- a number no dog on it
   * wears -- and sorted that dog ahead of every genuine entry.
   */
  /**
   * MYK9-243. The CATALOG page printed `String(entry.armband)` raw, bypassing
   * the shared formatter that the score and check-in rows already used. It
   * was the one surface where the sentinel still reached paper after #1773,
   * and a mutation check found it unguarded -- restoring the raw print broke
   * no test.
   */
  it('prints the armband through the shared formatter on the CATALOG page too', () => {
    const { texts } = renderPageOfKind('catalog', { armband: null });

    // An unassigned dog shows an em dash on the catalog, exactly as it does
    // on the check-in and score pages.
    expect(texts).toContain('\u2014');
    expect(texts).not.toContain('0');
    expect(texts).not.toContain('null');
  });

  it('prints a suffixed armband on the CATALOG page verbatim', () => {
    const { texts } = renderPageOfKind('catalog', { armband: '12A' });

    expect(texts).toContain('12A');
  });

  it('prints a suffixed armband verbatim, never as #0', () => {
    const texts = capturedTextsForEntries([
      reportEntry('plain', 'c1', 't1', '12'),
      reportEntry('suffixed', 'c1', 't1', '12A'),
    ]);

    expect(texts.some(text => text.includes('#12A'))).toBe(true);
    // The two failure modes it used to have: the sentinel, and the em dash
    // my own earlier range fix would have given it (MYK9-243 review note).
    expect(texts.some(text => text.includes('#0'))).toBe(false);
    expect(texts.some(text => text.includes('#\u2014'))).toBe(false);
  });

  it('puts a suffixed armband in the page range, with its suffix', () => {
    const texts = capturedTextsForEntries([
      reportEntry('plain', 'c1', 't1', '12'),
      reportEntry('suffixed', 'c1', 't1', '12A'),
    ]);

    // The header must agree with the rows beneath it: printing the sort key
    // would render "Armbands 12-12" for a page that visibly contains a 12A.
    expect(texts.some(text => text.includes('Armbands 12\u201312A'))).toBe(true);
  });

  it('orders a suffixed armband beside the number it extends', () => {
    // Not at the front (the old 0 sentinel) and not at the end (a naive text
    // sort would give 12, 12A, 9 -- and put 9 last).
    const texts = capturedTextsForEntries([
      reportEntry('thirteen', 'c1', 't1', '13', null),
      reportEntry('suffixed', 'c1', 't1', '12A', null),
      reportEntry('nine', 'c1', 't1', '9', null),
      reportEntry('twelve', 'c1', 't1', '12', null),
    ]);

    const order = texts
      .filter(text => /^#(\d|\u2014)/.test(text))
      .map(text => text.slice(1).split(' ')[0]);
    expect(order).toEqual(['9', '12', '12A', '13']);
  });

  it('sorts a dog with no armband LAST, not first', () => {
    // The old numeric model gave it 0, which put the one dog nobody can
    // identify at the head of the running order.
    const texts = capturedTextsForEntries([
      reportEntry('none', 'c1', 't1', 0, null),
      reportEntry('two', 'c1', 't1', '2', null),
      reportEntry('one', 'c1', 't1', '1', null),
    ]);

    const order = texts
      .filter(text => /^#(\d|\u2014)/.test(text))
      .map(text => text.slice(1).split(' ')[0]);
    expect(order).toEqual(['1', '2', '\u2014']);
  });

  it('omits the range entirely when no armband on the page is assigned', () => {
    const texts = capturedTextsForEntries([
      reportEntry('a', 'c1', 't1', 0),
      reportEntry('b', 'c1', 't1', 0),
    ]);

    // Not identifiable by armband, so it claims nothing -- rather than
    // printing "Armband 0" on paper a judge retains for a year.
    expect(texts.some(text => text.includes('Armband'))).toBe(false);
  });

  /**
   * Round-1 finding #1 (task-5 review): the previous continuation-page test
   * asserted the `(2/3)` title suffix and the class label, but never the
   * armband range the spec actually requires for identifying a separated
   * page. This proves each page prints ITS OWN entries' range — not the
   * whole class's 101-112 — by decoding each PDF page independently.
   */
  it('prints the armband range for the entries actually on that page, not the whole class', async () => {
    const twelveDogClass: EmergencyPacketInput = structuredClone(fixture) as EmergencyPacketInput;
    twelveDogClass.trials = [twelveDogClass.trials[0]];
    twelveDogClass.classes = [twelveDogClass.classes[0]];
    twelveDogClass.entries = Array.from({ length: 12 }, (_, index) =>
      reportEntry(`entry-${index}`, 'c1', 't1', 101 + index)
    );

    const model = buildEmergencyPacketModel(twelveDogClass);
    const scorePageIndexes = model.pages
      .map((page, index) => ({ page, index }))
      .filter(({ page }) => page.kind === 'score-recording')
      .map(({ index }) => index);
    // SCORE_ROWS_FIRST_PAGE = SCORE_ROWS_CONTINUATION = 5: 12 dogs -> 5, 5, 2.
    expect(scorePageIndexes).toHaveLength(3);

    const bytes = buildEmergencyTrialPacketPdf(model);
    const [firstText, continuationText, lastText] = await Promise.all(
      scorePageIndexes.map(index => extractPdfTextForPage(bytes, index))
    );

    expect(firstText).toContain('Armbands 101\u2013105');
    expect(continuationText).toContain('Armbands 106\u2013110');
    expect(lastText).toContain('Armbands 111\u2013112');
    // Each page's range is its OWN, not the whole class's 101-112.
    expect(firstText).not.toContain('Armbands 106');
    expect(continuationText).not.toContain('Armbands 101');
  });

  /**
   * Round-1 finding #3 (task-5 review): `SCORE_ROWS_FIRST_PAGE`/
   * `SCORE_ROWS_CONTINUATION` (emergencyTrialPacket.ts) and
   * `SCORE_BLOCK_HEIGHT_MM` (this module) can't import each other —
   * emergencyTrialPacket.ts builds the model that this module renders, so
   * the reverse import would cycle. That makes their agreement structural,
   * not enforced by the type system, so a future change to either constant
   * (or to the header's line budget) can silently reopen the 1.6mm overflow
   * this task fixed. This test imports both modules and re-derives the same
   * worst case documented above `MAX_DETAIL_LINES`, so a future edit fails
   * HERE instead of on a printed page.
   */
  it('keeps score rows, block height, and the worst-case header inside the footer', () => {
    // Text above the footer needs about 3mm for its own height.
    const limit = PAGE_FOOTER_Y_MM - 3;
    expect(
      classHeaderMaxTableTop + SCORE_ROWS_FIRST_PAGE * SCORE_BLOCK_HEIGHT_MM
    ).toBeLessThanOrEqual(limit);
    expect(
      classHeaderMaxTableTop + SCORE_ROWS_CONTINUATION * SCORE_BLOCK_HEIGHT_MM
    ).toBeLessThanOrEqual(limit);
    // Check-in: a header row and twenty dogs, 10mm each.
    expect(classHeaderMaxTableTop + 21 * 10).toBeLessThanOrEqual(limit);
    // Prove the guard is sensitive: one more score block overflows.
    expect(
      classHeaderMaxTableTop + (SCORE_ROWS_CONTINUATION + 1) * SCORE_BLOCK_HEIGHT_MM
    ).toBeGreaterThan(limit);
  });
});

describe('class page header and footer (MYK9-3820, MYK9-3822)', () => {
  interface Drawn {
    text: string;
    x: number;
    y: number;
    size: number;
    width: number;
  }

  /** Every string on one page, with where and how large it was drawn. */
  function drawPage(
    kind: EmergencyPacketPageKind,
    classOverrides: Partial<EmergencyPacketClass> = {},
    showName = 'Prairie Fall Trial'
  ): { drawn: Drawn[]; tableTop: number | undefined } {
    const input: EmergencyPacketInput = structuredClone(fixture) as EmergencyPacketInput;
    input.show.name = showName;
    input.trials = [input.trials[0]];
    input.classes = [{ ...input.classes[0], ...classOverrides }];
    input.entries = [reportEntry('e1', 'c1', 't1', 101)];
    const model = buildEmergencyPacketModel(input);
    const page = model.pages.find(candidate => candidate.kind === kind);
    if (!page) throw new Error(`drawPage: no '${kind}' page`);
    const drawn: Drawn[] = [];
    let tableTop: number | undefined;
    const RecordingJsPdf = function (options: ConstructorParameters<typeof jsPDF>[0]) {
      const real = new jsPDF(options);
      const originalText = real.text.bind(real);
      (real as unknown as { text: typeof real.text }).text = ((
        value: string | string[],
        x: number,
        y: number,
        opts?: Parameters<typeof real.text>[3]
      ) => {
        for (const text of [value].flat()) {
          drawn.push({ text, x, y, size: real.getFontSize(), width: real.getTextWidth(text) });
        }
        return originalText(value, x, y, opts);
      }) as typeof real.text;
      const originalRect = real.rect.bind(real);
      (real as unknown as { rect: typeof real.rect }).rect = ((
        x: number,
        y: number,
        w: number,
        h: number,
        style?: string
      ) => {
        if (x === 14 && w > 100) tableTop ??= y;
        return originalRect(x, y, w, h, style);
      }) as typeof real.rect;
      return real;
    } as unknown as JsPdfConstructor;
    buildEmergencyTrialPacketPdfWithCtor(
      { ...model, pages: [{ ...page, pageNumber: 1 }] },
      RecordingJsPdf
    );
    return { drawn, tableTop };
  }

  it.each(['score-recording', 'check-in'] as const)(
    'makes the class the largest text on the %s page, with trial and judge next',
    kind => {
      const { drawn } = drawPage(kind);
      const classLine = drawn.find(
        item => item.y === 19 && item.text.includes('Container Novice A')
      );
      const trialLine = drawn.find(item => item.text.includes('Judge: Judge One'));
      const formName = drawn.find(item => /Scoresheet|Check-in/.test(item.text));
      const sizes = drawn.map(item => item.size);

      expect(classLine?.size).toBe(Math.max(...sizes));
      expect(sizes.filter(size => size === classLine?.size)).toHaveLength(1);
      expect(trialLine?.text).toContain('Saturday');
      expect(trialLine?.size).toBe(13);
      expect(formName?.size).toBe(8);
    }
  );

  it.each(['score-recording', 'check-in', 'certification', 'catalog'] as const)(
    'prints the generation time in the %s footer and not above the title',
    kind => {
      const { drawn } = drawPage(kind);
      const generated = drawn.filter(item => item.text.startsWith('Generated '));

      expect(generated).toHaveLength(1);
      expect(generated[0]?.y).toBe(PAGE_FOOTER_Y_MM);
      // To the second: a corrected copy built the same minute must not look like the old one.
      expect(generated[0]?.text).toMatch(/ \d+:\d{2}:\d{2} [AP]M .* · Page 1 of 1$/);
    }
  );

  it('keeps long show, class and judge names clear of each other and of the table', () => {
    const { drawn, tableTop } = drawPage(
      'score-recording',
      {
        element: 'Interior and Exterior Combined Championship',
        level: 'Advanced Qualifying Round',
        judgeName: 'Alexandra Bartholomew Featherstonehaugh-Willoughby of Stratford',
        ringLabel: 'Ring 1',
        numAreas: 3,
        timeLimitArea2Seconds: 120,
        timeLimitArea3Seconds: 90,
        numHides: 4,
        distractionCount: 2,
      },
      'The Greater Prairie Regional Kennel and Obedience Club Annual Autumn Scent Work Weekend'
    );
    const header = drawn.filter(item => item.y < (tableTop ?? 0));
    const [generated] = drawn.filter(item => item.text.startsWith('Generated '));
    const footer = drawn.filter(item => item.y > PAGE_FOOTER_Y_MM - 4 && item !== generated);
    const label = footer.find(item => item.y === PAGE_FOOTER_Y_MM);

    expect(tableTop).toBeLessThanOrEqual(classHeaderMaxTableTop);
    for (const item of header.filter(candidate => candidate.x === 14)) {
      expect(item.x + item.width).toBeLessThanOrEqual(201.9);
    }
    expect((label?.x ?? 0) + (label?.width ?? 0)).toBeLessThan(
      (generated?.x ?? 0) - (generated?.width ?? 0)
    );
    // The show name is cut before the ring and class are.
    const printed = footer.map(item => item.text).join(' ');
    expect(printed).toContain('Ring 1');
    expect(printed).toContain('Advanced Qualifying Round');
  });
});
