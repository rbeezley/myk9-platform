import { afterEach, describe, expect, it, vi } from 'vitest';
import { revealForm } from './useRevealOpenedForm';

function pane(formTop: number, checklistBottom: number) {
  const wrapper = document.createElement('div');
  const form = document.createElement('section');
  const checklist = document.createElement('div');
  checklist.setAttribute('data-form-checklist', '');
  form.style.scrollMarginTop = '64px';
  form.append(checklist);
  wrapper.append(form);
  document.body.append(wrapper);
  form.getBoundingClientRect = () => ({ top: formTop }) as DOMRect;
  checklist.getBoundingClientRect = () => ({ bottom: checklistBottom }) as DOMRect;
  const scrollIntoView = vi.fn();
  form.scrollIntoView = scrollIntoView;
  return { wrapper, scrollIntoView };
}

describe('revealForm (MYK9-3276)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it.each([
    ['the checklist ends below the screen', 400, window.innerHeight + 50, true],
    ['the form starts above the screen', -300, 100, true],
    ['the form already fits', 400, window.innerHeight - 50, false],
    ['the form is already pinned and only long', 64, window.innerHeight + 50, false],
  ])('when %s', (_case, top, bottom, moves) => {
    const { wrapper, scrollIntoView } = pane(top, bottom);
    revealForm(wrapper);
    expect(scrollIntoView).toHaveBeenCalledTimes(moves ? 1 : 0);
  });
});
