/**
 * The rush driver must never untick a class it already ticked (MYK9-3881).
 */
import { describe, it, expect, vi } from 'vitest';
import { clickIfUnticked } from './loadEntryRushExhibitor';

function box(attributes: Record<string, string>) {
  const element = document.createElement('span');
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  const onClick = vi.fn();
  element.addEventListener('click', onClick);
  clickIfUnticked(element);
  return onClick;
}

describe('clickIfUnticked', () => {
  it('leaves a ticked box alone', () => {
    expect(box({ 'aria-checked': 'true' })).not.toHaveBeenCalled();
  });

  it('clicks an unticked, enabled box', () => {
    expect(box({ 'aria-checked': 'false' })).toHaveBeenCalledTimes(1);
  });

  it('does not click a disabled box', () => {
    expect(box({ 'aria-checked': 'false', 'aria-disabled': 'true' })).not.toHaveBeenCalled();
    expect(box({ 'aria-checked': 'false', 'data-disabled': '' })).not.toHaveBeenCalled();
  });
});
