import { describe, it, expect } from 'vitest';
import type { ReportEntry } from '../types';
import { paginateAkcDogs } from '../akcCatalogPaging';

const dog = (id: number, over: Partial<ReportEntry> = {}): ReportEntry =>
  ({
    id: `d${id}`,
    callName: 'Fig',
    breed: 'Beagle',
    handler: 'Jo Lee',
    ownerName: 'Jo Lee',
    ownerAddress: '1 Oak Lane, Austin, TX 78701',
    registeredName: 'Fig Newton',
    resultText: 'nq',
    ...over,
  }) as unknown as ReportEntry;

const many = (count: number, over: Partial<ReportEntry> = {}) =>
  Array.from({ length: count }, (_, index) => dog(index, over));

const sizes = (rows: ReportEntry[], notice = false) =>
  paginateAkcDogs(rows, notice).map(page => page.length);

describe('paginateAkcDogs', () => {
  it('puts six dogs on a page when every field fits one line', () => {
    expect(sizes(many(12))).toEqual([6, 6]);
  });

  // MYK9-3812: ordinary names of about 20 characters and a full mailing address
  // print on one line each, so six dogs still fit.
  it('puts six dogs on a page with ordinary long names and addresses', () => {
    const ordinary = many(12, {
      callName: 'Darby',
      registrationNumber: 'RN22226105',
      registeredName: "Silverdal's All That Bling @ Wil-Mar",
      breed: 'German Shorthaired Pointer',
      ownerName: 'Christine Richardson',
      handler: 'Jennifer Montgomery',
      ownerAddress: '995 Stonecastle Drive, St. Paul, Missouri 63366',
    });
    expect(sizes(ordinary)).toEqual([6, 6]);
  });

  it('counts wide lettering as the second line it prints on', () => {
    const wide = many(6, { ownerName: 'WILHELMINA WOODWARDSON' });
    expect(sizes(wide)).toEqual([5, 1]);
  });

  // Printed columns are narrowed by the report page's print padding: these two
  // fit 385px and 395px, but the columns are 347px and 357px.
  it.each([
    [
      'registered name',
      { registeredName: 'GCHG CH Windsong Meadows Northern Lights Over The Ridge' },
    ],
    ['address', { ownerAddress: '12345 North Old Whispering Pines Road, Saint Charles, MO 63301' }],
  ])('counts the second line of a long %s', (_field, over) => {
    expect(sizes(many(6, over))).toEqual([5, 1]);
  });

  it('keeps six dogs when the reason fits beside its status in the smaller type', () => {
    const excused = many(6, {
      resultText: 'excused',
      resultReason: 'Dog relieved itself in the search area',
    });
    expect(sizes(excused)).toEqual([6]);
  });

  it('puts fewer on a page when names and addresses wrap', () => {
    const long = many(8, {
      registeredName: 'GCH CH Fernhollow Freedom Song Of The Northern Lights Over Maplebrook',
      ownerName: 'Alexandria Featherstonehaugh-Worthington',
      handler: 'Alexandria Featherstonehaugh-Worthington',
      ownerAddress: '12345 North Old Whispering Pines Boulevard, Saint Charles, MO 63301',
    });
    expect(sizes(long)).toEqual([3, 3, 2]);
  });

  it('gives the notice room on the first page only', () => {
    expect(sizes(many(10), true)).toEqual([5, 5]);
  });

  it('gives a class with no dogs its one page', () => {
    expect(sizes([])).toEqual([0]);
  });
});
