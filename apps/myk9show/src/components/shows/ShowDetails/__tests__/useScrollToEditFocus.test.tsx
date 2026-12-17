import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useScrollToEditFocus } from '../useScrollToEditFocus';

let scrollIntoView: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
  scrollIntoView = vi.fn();
  Element.prototype.scrollIntoView = scrollIntoView as unknown as Element['scrollIntoView'];
});

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('useScrollToEditFocus', () => {
  it('scrolls to the target once it mounts, then reports done', () => {
    const onDone = vi.fn();
    renderHook(() => useScrollToEditFocus('entry-dates', 'basic', onDone));

    vi.advanceTimersByTime(40);
    expect(scrollIntoView).not.toHaveBeenCalled();

    const target = document.createElement('div');
    target.id = 'show-entry-period';
    document.body.append(target);
    vi.advanceTimersByTime(40);

    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('does nothing while the panel shows a different tab', () => {
    const onDone = vi.fn();
    const target = document.createElement('div');
    target.id = 'show-entry-period';
    document.body.append(target);
    renderHook(() => useScrollToEditFocus('entry-dates', 'venue', onDone));

    vi.advanceTimersByTime(600);
    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
  });

  it('gives up after about half a second when the target never appears', () => {
    const onDone = vi.fn();
    renderHook(() => useScrollToEditFocus('own-premium', 'venue', onDone));

    vi.advanceTimersByTime(1000);
    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('keeps looking for a section that downloads on first use, and focuses its heading (MYK9-3150)', () => {
    const onDone = vi.fn();
    renderHook(() => useScrollToEditFocus('club-waivers', 'venue', onDone));

    // Well past the usual half second: the chunk is still downloading.
    vi.advanceTimersByTime(3000);
    expect(onDone).not.toHaveBeenCalled();

    const heading = document.createElement('div');
    heading.id = 'club-waivers-heading';
    heading.tabIndex = -1;
    document.body.append(heading);
    vi.advanceTimersByTime(100);

    expect(scrollIntoView).toHaveBeenCalled();
    expect(heading).toHaveFocus();
  });

  it('stops looking for it after about ten seconds, as when offline (MYK9-3150)', () => {
    const onDone = vi.fn();
    renderHook(() => useScrollToEditFocus('club-waivers', 'venue', onDone));
    vi.advanceTimersByTime(12000);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('does nothing without a focus request', () => {
    const onDone = vi.fn();
    renderHook(() => useScrollToEditFocus(null, 'basic', onDone));
    vi.advanceTimersByTime(1000);
    expect(onDone).not.toHaveBeenCalled();
  });
});

describe('useScrollToEditFocus inside a scroller (MYK9-2836, MYK9-2837)', () => {
  /** A scrolling panel 400px tall at y=0 with the target `offset` px below its top. */
  function mountScroller(offset: { value: number }) {
    const scroller = document.createElement('div');
    scroller.style.overflowY = 'auto';
    Object.defineProperty(scroller, 'scrollHeight', { value: 2000 });
    Object.defineProperty(scroller, 'clientHeight', { value: 400 });
    scroller.getBoundingClientRect = () => ({ top: 0, bottom: 400, height: 400 }) as DOMRect;
    const target = document.createElement('div');
    target.id = 'show-entry-period';
    target.getBoundingClientRect = () =>
      ({
        top: offset.value - scroller.scrollTop,
        bottom: offset.value - scroller.scrollTop + 40,
        height: 40,
      }) as DOMRect;
    scroller.append(target);
    document.body.append(scroller);
    return { scroller, target };
  }

  it('scrolls the panel, not the page, and re-centres when the layout shifts under it', () => {
    const offset = { value: 900 };
    const { scroller } = mountScroller(offset);
    const onDone = vi.fn();
    renderHook(() => useScrollToEditFocus('entry-dates', 'basic', onDone));

    vi.advanceTimersByTime(40);
    // Centre of the target (920) lands on the centre of the panel (200).
    expect(scroller.scrollTop).toBe(720);
    expect(scrollIntoView).not.toHaveBeenCalled();

    // Trial rows load above the target and push it down.
    offset.value = 1300;
    vi.advanceTimersByTime(40);
    expect(scroller.scrollTop).toBe(1120);
    expect(onDone).not.toHaveBeenCalled();

    vi.advanceTimersByTime(2000);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('leaves a target that is already clear of the edges where it is', () => {
    const offset = { value: 150 };
    const { scroller } = mountScroller(offset);
    renderHook(() => useScrollToEditFocus('entry-dates', 'basic', vi.fn()));
    vi.advanceTimersByTime(100);
    expect(scroller.scrollTop).toBe(0);
  });

  it('stops the moment the secretary scrolls', () => {
    const offset = { value: 900 };
    const { scroller } = mountScroller(offset);
    const onDone = vi.fn();
    renderHook(() => useScrollToEditFocus('entry-dates', 'basic', onDone));
    vi.advanceTimersByTime(40);

    window.dispatchEvent(new Event('wheel'));
    expect(onDone).toHaveBeenCalledTimes(1);

    scroller.scrollTop = 10;
    offset.value = 2000;
    vi.advanceTimersByTime(200);
    expect(scroller.scrollTop).toBe(10);
  });

  it('focuses a button target once, without scrolling, and still keeps it in view', () => {
    const offset = { value: 900 };
    const { scroller } = mountScroller(offset);
    const button = document.createElement('button');
    button.id = 'show-entry-period';
    button.getBoundingClientRect = () =>
      ({
        top: offset.value - scroller.scrollTop,
        bottom: offset.value - scroller.scrollTop + 40,
        height: 40,
      }) as DOMRect;
    document.getElementById('show-entry-period')?.remove();
    scroller.append(button);
    const focus = vi.spyOn(button, 'focus');
    renderHook(() => useScrollToEditFocus('entry-dates', 'basic', vi.fn()));

    vi.advanceTimersByTime(200);
    expect(focus).toHaveBeenCalledTimes(1);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(scroller.scrollTop).toBe(720);
  });

  it('removes every input listener it added, with the same capture option', () => {
    const offset = { value: 900 };
    mountScroller(offset);
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const { unmount } = renderHook(() => useScrollToEditFocus('entry-dates', 'basic', vi.fn()));
    vi.advanceTimersByTime(40);
    unmount();

    const added = add.mock.calls.filter(([type]) =>
      ['wheel', 'touchstart', 'pointerdown', 'keydown'].includes(type)
    );
    expect(added).toHaveLength(4);
    for (const [type, listener, options] of added) {
      expect(remove).toHaveBeenCalledWith(type, listener, options);
    }
  });
});
