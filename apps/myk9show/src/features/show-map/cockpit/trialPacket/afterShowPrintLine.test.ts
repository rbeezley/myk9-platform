import { describe, expect, it } from 'vitest';
import { printLine } from './afterShowPrintLine';

describe('printLine (S22)', () => {
  it('counts what the button prints and names the other part separately', () => {
    expect(printLine('reports', 3, 2)).toBe(
      'Print 3 reports. 2 registry forms available separately'
    );
    expect(printLine('forms', 3, 1)).toBe('Print 1 registry form. 3 reports available separately');
  });

  it('says nothing about a part that has nothing', () => {
    expect(printLine('reports', 1, 0)).toBe('Print 1 report');
    expect(printLine('forms', 0, 2)).toBe('Print 2 registry forms');
  });
});
