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
    target.id = 'show-edit-entry-dates';
    document.body.append(target);
    vi.advanceTimersByTime(40);

    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('does nothing while the panel shows a different tab', () => {
    const onDone = vi.fn();
    const target = document.createElement('div');
    target.id = 'show-edit-entry-dates';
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

  it('does nothing without a focus request', () => {
    const onDone = vi.fn();
    renderHook(() => useScrollToEditFocus(null, 'basic', onDone));
    vi.advanceTimersByTime(1000);
    expect(onDone).not.toHaveBeenCalled();
  });
});
