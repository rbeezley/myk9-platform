// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clickThroughQualifiedSave } from './loadBrowserRunner';

/**
 * MYK9-3026: a Qualified cannot be saved without a time, so every scoring session
 * in every load run sat on a disabled Save until the harness gave up. These tests
 * drive the in-page click sequence against a stand-in for the scoresheet.
 */
function mountScoresheet({ needsTime }: { needsTime: boolean }) {
  document.body.innerHTML = `
    <button data-testid="result-Q">Qualified</button>
    <button id="max">Use max time</button>
    <button id="save" data-testid="submit-btn" ${needsTime ? 'disabled' : ''}>Save</button>`;
  const save = document.getElementById('save') as HTMLButtonElement;
  const confirmClicks: string[] = [];
  document.getElementById('max')!.addEventListener('click', () => {
    save.disabled = false;
  });
  save.addEventListener('click', () => {
    const confirm = document.createElement('button');
    confirm.dataset.testid = 'confirm-submit-btn';
    confirm.addEventListener('click', () => confirmClicks.push('confirm'));
    document.body.append(confirm);
  });
  return { confirmClicks, q: document.querySelector('[data-testid="result-Q"]')! };
}

describe('clickThroughQualifiedSave', () => {
  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(cb, 0));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('adds the max time when Save stays disabled, then saves and confirms', async () => {
    const { confirmClicks, q } = mountScoresheet({ needsTime: true });
    await expect(clickThroughQualifiedSave(q)).resolves.toBe(true);
    expect(confirmClicks).toEqual(['confirm']);
  });

  it('still saves a sheet that needs no time', async () => {
    const { confirmClicks, q } = mountScoresheet({ needsTime: false });
    await expect(clickThroughQualifiedSave(q)).resolves.toBe(true);
    expect(confirmClicks).toEqual(['confirm']);
  });

  it('reports failure when Save never enables', async () => {
    document.body.innerHTML = `<button data-testid="result-Q">Q</button>
      <button data-testid="submit-btn" disabled>Save</button>`;
    const q = document.querySelector('[data-testid="result-Q"]')!;
    await expect(clickThroughQualifiedSave(q)).resolves.toBe(false);
  });
});
