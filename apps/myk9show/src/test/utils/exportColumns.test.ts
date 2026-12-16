import { beforeEach, describe, expect, it } from 'vitest';
import {
  loadExportColumns,
  resolveSavedColumns,
  saveExportColumns,
  selectExportColumns,
} from '@/utils/exportColumns';

const headers = ['A', 'B', 'C'];

describe('selectExportColumns', () => {
  it('keeps chosen columns in the original order', () => {
    const out = selectExportColumns(headers, [['1', '2', '3']], ['C', 'A']);
    expect(out).toEqual({ headers: ['A', 'C'], rows: [['1', '3']] });
  });
  it('ignores a chosen name that is not a header', () => {
    expect(selectExportColumns(headers, [['1', '2', '3']], ['B', 'Z']).headers).toEqual(['B']);
  });
});

describe('resolveSavedColumns', () => {
  it('selects everything when nothing was saved', () => {
    expect(resolveSavedColumns(headers, null)).toEqual(headers);
  });
  it('drops saved columns that no longer exist', () => {
    expect(resolveSavedColumns(headers, ['C', 'Gone'])).toEqual(['C']);
  });
  it('falls back to everything when none of the saved columns remain', () => {
    expect(resolveSavedColumns(headers, ['Gone'])).toEqual(headers);
  });
});

describe('saved choice', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });
  it('round-trips per export', () => {
    saveExportColumns('entries', ['A']);
    expect(loadExportColumns('entries')).toEqual(['A']);
    expect(loadExportColumns('other')).toBeNull();
  });
  it('ignores corrupt storage', () => {
    window.localStorage.setItem('myk9:export-columns:entries', '{oops');
    expect(loadExportColumns('entries')).toBeNull();
  });
});
