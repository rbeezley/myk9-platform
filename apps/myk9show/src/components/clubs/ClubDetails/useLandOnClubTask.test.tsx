import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useLandOnClubTask } from './useLandOnClubTask';

function setup(arrival: string, active: string, ready = true) {
  const target = document.createElement('div');
  const scroll = vi.fn();
  target.scrollIntoView = scroll;
  const header = document.createElement('div');
  const hook = renderHook(
    (props: { active: string; ready: boolean }) =>
      useLandOnClubTask(
        arrival,
        props.active,
        props.ready,
        { current: target },
        { current: header }
      ),
    { initialProps: { active, ready } }
  );
  return { scroll, ...hook };
}

describe('useLandOnClubTask (MYK9-3004)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each(['members', 'payments'])('brings the %s task to the top on arrival', tab => {
    const { scroll } = setup(tab, tab);
    expect(scroll).toHaveBeenCalledWith({ block: 'start' });
  });

  it('does not scroll for Shows or About links', () => {
    expect(setup('', 'shows').scroll).not.toHaveBeenCalled();
    expect(setup('about', 'about').scroll).not.toHaveBeenCalled();
  });

  it('waits until roles are known, and skips a tab rewritten to Shows', () => {
    const { scroll, rerender } = setup('payments', 'payments', false);
    expect(scroll).not.toHaveBeenCalled();
    rerender({ active: 'shows', ready: true });
    expect(scroll).not.toHaveBeenCalled();
  });

  it('follows the header while it settles, until the person scrolls', () => {
    const callbacks: Array<() => void> = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          callbacks.push(cb);
        }
        observe() {}
        disconnect() {}
      }
    );
    const { scroll } = setup('members', 'members');
    expect(scroll).toHaveBeenCalledTimes(1);
    callbacks[0]?.();
    expect(scroll).toHaveBeenCalledTimes(2);
    window.dispatchEvent(new Event('wheel'));
    callbacks[0]?.();
    expect(scroll).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });

  it('never scrolls on a tab clicked after arrival', () => {
    const { scroll, rerender } = setup('', 'shows');
    rerender({ active: 'members', ready: true });
    expect(scroll).not.toHaveBeenCalled();
  });
});
