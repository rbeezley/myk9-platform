import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument } from 'pdf-lib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DbClass, DbEntry, DbTrial } from '@/types/database-mappings';
import type { Show } from '@/types/show-types';
import { extractDrawnPdfText } from '@/features/organization-forms/__tests__/testPdfText';
import * as form from '@/features/organization-forms/akcScentWorkScoreSheet';
import { HALF_SHEET_NOT_SAVED, halfSheetClasses, renderAkcHalfSheet } from './akcHalfSheet';
import { toScoresheetModel } from './toScoresheetModel';
import type { ReportDataSet } from './types';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..');

const show = {
  id: 'show-1',
  name: 'Spring Trial',
  organization: 'AKC',
  startDate: '2026-04-12',
  endDate: '2026-04-13',
} as Show;

const trial = (id: string, date: string, eventNumber: string) =>
  ({
    id,
    date,
    trial_number: 1,
    registry_id: 'AKC',
    event_number: eventNumber,
    name: null,
  }) as unknown as DbTrial;

const scentClass = (id: string, trialId: string, element: string, order: number) =>
  ({
    id,
    trial_id: trialId,
    element,
    level: 'Novice',
    section: 'A',
    class_number: null,
    display_order: order,
    time_limit_seconds: 120,
    num_areas: 1,
  }) as unknown as DbClass;

const entry = (classId: string, armband: number, runOrder: number, status?: string) =>
  ({
    id: `${classId}-${armband}`,
    class_id: classId,
    armband,
    run_order: runOrder,
    entry_status: status ?? 'accepted',
    handler: 'Jamie Walker',
    dog: { call_name: `Dog${armband}`, breed: `Breed${armband}` },
  }) as unknown as DbEntry;

const saturday = trial('trial-1', '2026-04-12', '2026000001');
const sunday = trial('trial-2', '2026-04-13', '2026000002');
const containers = scentClass('class-1', 'trial-1', 'Container', 1);
const interiors = scentClass('class-2', 'trial-1', 'Interior', 2);
const buried = scentClass('class-3', 'trial-2', 'Buried', 1);
const empty = scentClass('class-4', 'trial-2', 'Exterior', 2);

// Deliberately out of trial and class order: the sheets set the order.
const dataset: ReportDataSet = {
  show,
  pages: [
    { trial: sunday, classData: empty, entries: [] },
    { trial: sunday, classData: buried, entries: [entry('class-3', 7, 1)] },
    { trial: saturday, classData: interiors, entries: [entry('class-2', 5, 1)] },
    {
      trial: saturday,
      classData: containers,
      entries: [
        entry('class-1', 1, 3),
        entry('class-1', 2, 1),
        entry('class-1', 3, 2),
        entry('class-1', 4, 4, 'withdrawn'),
      ],
    },
  ],
};

const oneClass: ReportDataSet = { show, pages: [dataset.pages[3]!] };

function stubTemplate() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      const bytes = await readFile(resolve(repoRoot, 'docs/AKC-forms/SW-Scoresheet.pdf'));
      return new Response(new Uint8Array(bytes), {
        headers: { 'content-type': 'application/pdf' },
      });
    })
  );
}

const armbands = (data: ReportDataSet, sortOrder: string) =>
  halfSheetClasses(form, data, sortOrder).map(rows => rows.map(row => row.armNumber));

describe('AKC half sheet from Sheet size', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each(['run-order', 'armband'])(
    'lists the dogs of the full and quarter sheets in the same order, sorted by %s',
    sortOrder => {
      for (const data of [oneClass, dataset]) {
        for (const layout of [undefined, 'quarter' as const]) {
          const printed = toScoresheetModel(data, sortOrder, layout)
            .pages.filter(page => page.kind === 'score-recording')
            .flatMap(page => page.entries.map(row => String(row.armband)));
          expect(armbands(data, sortOrder).flat()).toEqual(printed);
        }
      }
    }
  );

  it('follows trial then class order, leaving out a class with no dogs', () => {
    expect(armbands(dataset, 'run-order')).toEqual([['2', '3', '1'], ['5'], ['7']]);
    expect(armbands(dataset, 'armband')).toEqual([['1', '2', '3'], ['5'], ['7']]);
  });

  it('gives each class its own trial date, event number and class name', () => {
    const headers = halfSheetClasses(form, dataset, 'run-order').map(rows => rows[0]);
    expect(headers.map(row => [row?.date, row?.eventNumber, row?.className])).toEqual([
      ['4/12/2026', '2026000001', 'Container Novice A'],
      ['4/12/2026', '2026000001', 'Interior Novice A'],
      ['4/13/2026', '2026000002', 'Buried Novice A'],
    ]);
  });

  // MYK9-3767: the half sheet and the other sizes must give a judge the same list.
  it('leaves out every dog that is not running', () => {
    const sittingOut = [
      { entry_status: 'withdrawn' },
      { entry_status: 'scratched' },
      { check_in_status: 'pulled' },
      { result_status: 'absent' },
      { result_status: 'withdrawn' },
      { entry_status: 'waitlisted' },
      { entry_status: 'pending-payment' },
      { entry_status: 'submitted' },
      { entry_status: 'moved' },
      { entry_status: 'not_accepted' },
    ].map((state, index) => ({ ...entry('class-1', 200 + index, index), ...state }));
    const data: ReportDataSet = {
      show,
      pages: [
        {
          trial: saturday,
          classData: containers,
          entries: [...sittingOut, ...oneClass.pages[0]!.entries] as DbEntry[],
        },
      ],
    };

    expect(armbands(data, 'run-order')).toEqual([['2', '3', '1']]);
  });

  it('fills every field of a half sheet from its class and dog', () => {
    expect(halfSheetClasses(form, oneClass, 'armband')[0]).toEqual(
      ['1', '2', '3'].map(armband => ({
        armNumber: armband,
        breed: `Breed${armband}`,
        callName: `Dog${armband}`,
        className: 'Container Novice A',
        date: '4/12/2026',
        eventNumber: '2026000001',
        timeLimits: '2 min',
      }))
    );
  });

  it("keeps each dog's breed with that dog", async () => {
    stubTemplate();
    const rows = halfSheetClasses(form, dataset, 'run-order').flat();
    expect(rows.map(row => [row.armNumber, row.breed])).toEqual(
      ['2', '3', '1', '5', '7'].map(armband => [armband, `Breed${armband}`])
    );
    const drawn = await extractDrawnPdfText(await renderAkcHalfSheet(oneClass, 'run-order'), 0);
    expect(drawn.filter(text => text.startsWith('Breed'))).toEqual(['Breed2', 'Breed3']);
  });

  it('never puts two classes on one page', async () => {
    stubTemplate();
    // Three dogs take two pages, then one page for each of the two one-dog classes.
    const all = await PDFDocument.load(await renderAkcHalfSheet(dataset, 'run-order'));
    expect(all.getPageCount()).toBe(4);
    // Each page draws its own dogs only.
    const bytes = await renderAkcHalfSheet(dataset, 'run-order');
    const names = await Promise.all(
      [0, 1, 2, 3].map(async page =>
        (await extractDrawnPdfText(bytes, page)).filter(text => text.startsWith('Dog'))
      )
    );
    expect(names).toEqual([['Dog2', 'Dog3'], ['Dog1'], ['Dog5'], ['Dog7']]);
    const one = await PDFDocument.load(await renderAkcHalfSheet(oneClass, 'run-order'));
    expect(one.getPageCount()).toBe(2);
  });

  it('says so on one page when no dog in the selection is running', async () => {
    stubTemplate();
    const bytes = await renderAkcHalfSheet(
      {
        show,
        pages: [
          {
            trial: saturday,
            classData: containers,
            entries: [entry('class-1', 4, 1, 'withdrawn')],
          },
        ],
      },
      'run-order'
    );
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
    expect((await extractDrawnPdfText(bytes, 0)).join(' ')).toContain('No dogs');
  });

  it('says plainly that the form is not saved when it cannot be fetched', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    await expect(renderAkcHalfSheet(oneClass, 'run-order')).rejects.toThrow(HALF_SHEET_NOT_SAVED);
  });
});
