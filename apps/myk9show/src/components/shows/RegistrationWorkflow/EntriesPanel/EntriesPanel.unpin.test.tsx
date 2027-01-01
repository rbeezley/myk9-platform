import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@/test/utils/testUtils';
import { EntriesPanel } from './EntriesPanel';
import { RegistrationShellChromeContext } from '../RegistrationShellChrome';

describe('EntriesPanel phone bar pinning (MYK9-3885)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('gives the shell its padding back when a tall footer shrinks and re-pins', () => {
    let footerHeight = window.innerHeight * 0.7;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement
    ) {
      const isBar = this.dataset.testid === 'entries-panel-bar';
      return { height: isBar ? 240 : footerHeight } as DOMRect;
    });
    const setBarHeight = vi.fn();
    render(
      <RegistrationShellChromeContext.Provider value={{ setBarHeight }}>
        <EntriesPanel groups={[]} />
      </RegistrationShellChromeContext.Provider>
    );
    const bar = screen.getByTestId('entries-panel-bar');
    expect(bar).not.toHaveClass('sticky');
    expect(setBarHeight).toHaveBeenLastCalledWith(0);

    footerHeight = window.innerHeight * 0.2;
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });

    expect(bar).toHaveClass('sticky');
    expect(setBarHeight).toHaveBeenLastCalledWith(240);
  });
});
