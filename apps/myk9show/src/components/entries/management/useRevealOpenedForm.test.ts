import { renderHook, act } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { revealForm, useRevealOpenedForm } from './useRevealOpenedForm';

/** A form whose name and last checklist button are each in sight or covered. */
function pane({ name, button }: { name: boolean; button: boolean }) {
  const wrapper = document.createElement('div');
  wrapper.innerHTML =
    '<section><h2>Casey Morgan</h2><div data-form-checklist><button></button></div></section>';
  document.body.append(wrapper);
  const form = wrapper.querySelector('section')!;
  const seen = new Map<Element, boolean>([
    [wrapper.querySelector('h2')!, name],
    [wrapper.querySelector('button')!, button],
  ]);
  // jsdom lays nothing out: each element gets its own row, and the hit test answers for that row.
  const rows = [...seen.keys()];
  rows.forEach((element, row) => {
    element.getBoundingClientRect = () =>
      ({ left: 0, width: 10, top: row * 100, bottom: row * 100 + 40 }) as DOMRect;
  });
  document.elementFromPoint = (_x, y) => {
    const element = rows[Math.floor(y / 100)]!;
    return seen.get(element) ? element : document.body;
  };
  const scrollIntoView = vi.fn();
  form.scrollIntoView = scrollIntoView;
  return { wrapper, scrollIntoView };
}

afterEach(() => {
  document.body.innerHTML = '';
  Reflect.deleteProperty(document, 'elementFromPoint');
});

describe('revealForm (MYK9-3276)', () => {
  it.each([
    ['the last button is out of sight', { name: true, button: false }, 1],
    ['the name is under the pinned header', { name: false, button: true }, 1],
    ['both are in sight', { name: true, button: true }, 0],
  ])('when %s', (_case, inSight, scrolls) => {
    const { wrapper, scrollIntoView } = pane(inSight);
    revealForm(wrapper);
    expect(scrollIntoView).toHaveBeenCalledTimes(scrolls);
  });
});

describe('useRevealOpenedForm (MYK9-3276)', () => {
  it('waits for the asked-for form, not the one still in the pane', () => {
    const { wrapper, scrollIntoView } = pane({ name: true, button: false });
    const { result, rerender } = renderHook(({ key }) => useRevealOpenedForm(key), {
      initialProps: { key: 'first' },
    });
    result.current.paneRef.current = wrapper as HTMLDivElement;

    act(() => result.current.requestReveal('second'));
    expect(scrollIntoView).not.toHaveBeenCalled();

    rerender({ key: 'second' });
    expect(scrollIntoView).toHaveBeenCalledTimes(1);

    rerender({ key: 'second' });
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });
});
