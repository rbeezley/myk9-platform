/**
 * MYK9-2860: select dog A, pick a class, Back, uncheck A, check dog B. Only B may be billed.
 */
import { describe, expect, it } from 'vitest';
import type { ClassSelectionData, HandlerInfo } from '@/types/show-registration-types';
import { makeHandlerKey } from '@/types/show-registration-types';
import {
  pruneClassSelections,
  pruneDeferredPairKeys,
  pruneHandlerAssignments,
} from './pruneDeselectedDogs';

const selection = (dogId: string, classId: string): ClassSelectionData =>
  ({ dogId, selectedClasses: [{ classId }] }) as unknown as ClassSelectionData;
const handler = (handlerName: string): HandlerInfo => ({ handlerName }) as unknown as HandlerInfo;

describe('pruneClassSelections', () => {
  it('drops the deselected dog and keeps the new one', () => {
    const result = pruneClassSelections([selection('doire', 'c1')], new Set(['zuzu']));
    expect(result).toEqual([]);
  });

  it('keeps every dog that is still selected, by reference when nothing changes', () => {
    const before = [selection('doire', 'c1'), selection('zuzu', 'c1')];
    expect(pruneClassSelections(before, new Set(['doire', 'zuzu']))).toBe(before);
    expect(pruneClassSelections(before, new Set(['zuzu']))).toEqual([selection('zuzu', 'c1')]);
  });
});

describe('pruneHandlerAssignments', () => {
  it('drops the handler answers of a deselected dog only', () => {
    const before = {
      [makeHandlerKey('doire', 'c1')]: handler('Sally'),
      [makeHandlerKey('zuzu', 'c1')]: handler('Mariana'),
    };
    const after = pruneHandlerAssignments(before, new Set(['zuzu']));
    expect(Object.keys(after)).toEqual([makeHandlerKey('zuzu', 'c1')]);
    expect(pruneHandlerAssignments(before, new Set(['doire', 'zuzu']))).toBe(before);
  });
});

describe('pruneDeferredPairKeys', () => {
  it('drops a deferral that names a deselected dog on either side or as the subject', () => {
    const keys = ['a+b>a', 'b+c>c', 'a+c>a'];
    expect(pruneDeferredPairKeys(keys, new Set(['a', 'b']))).toEqual(['a+b>a']);
    expect(pruneDeferredPairKeys(keys, new Set(['a', 'b', 'c']))).toBe(keys);
  });
});
