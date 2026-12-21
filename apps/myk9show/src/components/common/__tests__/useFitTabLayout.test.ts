import { describe, it, expect } from 'vitest';
import { chooseFitTabLayout } from '../useFitTabLayout';

// The six show tabs' whole-word widths, measured in the built app at 375px (owner choice
// 2026-12-21: one row when they fit, then three columns, then two).
const ROW_100 = [44, 73, 50, 48, 61, 54];

describe('chooseFitTabLayout', () => {
  it('keeps one row while every tab fits with room between neighbours', () => {
    expect(chooseFitTabLayout(ROW_100, ROW_100, 343)).toBe('row');
    // 330px of tabs plus 2px between each of the five neighbours = 340.
    expect(chooseFitTabLayout(ROW_100, ROW_100, 340)).toBe('row');
  });

  it('moves to three equal columns when the row would leave tabs touching', () => {
    expect(chooseFitTabLayout(ROW_100, ROW_100, 339)).toBe('cols3');
  });

  it('sizes the columns by the widest cell, not the row widths', () => {
    const cells = [72, 115, 81, 77, 97, 87];
    // Three columns of 115 plus two 2px gaps = 349.
    expect(
      chooseFitTabLayout(
        cells.map(w => w * 2),
        cells,
        349
      )
    ).toBe('cols3');
    expect(
      chooseFitTabLayout(
        cells.map(w => w * 2),
        cells,
        348
      )
    ).toBe('cols2');
  });

  it('falls back to two columns, never fewer, however large the text', () => {
    const huge = [400, 400, 400, 400, 400, 400];
    expect(chooseFitTabLayout(huge, huge, 320)).toBe('cols2');
  });

  it('stays a row before the strip has a width (first render, hidden strip)', () => {
    expect(chooseFitTabLayout(ROW_100, ROW_100, 0)).toBe('row');
    expect(chooseFitTabLayout([], [], 343)).toBe('row');
  });

  it('never wraps a strip of two or three tabs into a grid of one row', () => {
    expect(chooseFitTabLayout([200, 200], [200, 200], 300)).toBe('row');
    expect(chooseFitTabLayout([200, 200, 200], [200, 200, 200], 300)).toBe('cols2');
  });
});
