/**
 * MYK9-3697: Save Changes writes cards top to bottom, and one that fails does not stop the rest.
 */
import { describe, expect, it, vi } from 'vitest';
import { inPageOrder, saveStagedCards, type StagedCard } from '../stagedCards';

function card(label: string, node: HTMLElement, save = vi.fn().mockResolvedValue(undefined)) {
  return {
    label,
    node: () => node,
    target: () => null,
    problem: null,
    beforeShow: false,
    save,
  } satisfies StagedCard;
}

describe('staged cards', () => {
  it('orders cards as they sit on the page, not as they were changed', () => {
    const page = document.createElement('div');
    const first = page.appendChild(document.createElement('div'));
    const second = page.appendChild(document.createElement('div'));
    const ordered = inPageOrder([card('Wi-Fi', second), card('Venue', first)]);
    expect(ordered.map(c => c.label)).toEqual(['Venue', 'Wi-Fi']);
  });

  it('writes every card and returns only the ones that failed', async () => {
    const node = document.createElement('div');
    const broken = card('Venue', node, vi.fn().mockRejectedValue(new Error('offline')));
    const fine = card('Wi-Fi', node);
    await expect(saveStagedCards([broken, fine])).resolves.toEqual([broken]);
    expect(fine.save).toHaveBeenCalledTimes(1);
  });
});
