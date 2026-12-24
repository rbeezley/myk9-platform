import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { focusEntryRow } from '../focusEntryRow';

const addRow = () => {
  const row = document.createElement('div');
  row.setAttribute('data-entry-id', 'e1');
  row.innerHTML = '<a href="#e1">Run</a>';
  document.body.appendChild(row);
  return row.querySelector('a')!;
};

describe('focusEntryRow', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    Element.prototype.scrollIntoView = vi.fn();
    vi.stubGlobal('CSS', { escape: (value: string) => value });
  });
  afterEach(() => {
    vi.runAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('focuses a row that draws long after the tab opens', async () => {
    focusEntryRow('e1');
    await vi.advanceTimersByTimeAsync(10_000);
    const link = addRow();
    await vi.advanceTimersByTimeAsync(0);
    expect(document.activeElement).toBe(link);
  });

  it('leaves the exhibitor alone once they have done something else', async () => {
    focusEntryRow('e1');
    await vi.advanceTimersByTimeAsync(1_000);
    window.dispatchEvent(new Event('pointerdown'));
    const link = addRow();
    await vi.advanceTimersByTimeAsync(0);
    expect(document.activeElement).not.toBe(link);
  });
});
