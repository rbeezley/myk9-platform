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
