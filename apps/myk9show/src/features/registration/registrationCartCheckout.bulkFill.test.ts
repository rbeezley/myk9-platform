/**
 * MYK9-3892: Pay fills the cart through `addItems` (one insert, one re-read)
 * when the store offers it, instead of one insert and one re-read per line.
 */
import { describe, expect, it, vi } from 'vitest';
import { submitRegistrationCartCheckout } from './registrationCartCheckout';

function makeDeps(addedCount: number) {
  return {
    clearCart: vi.fn().mockResolvedValue(true),
    ensureCart: vi.fn().mockResolvedValue({ kind: 'ready', cart: { id: 'cart-1', items: [] } }),
    addItem: vi.fn().mockResolvedValue(true),
    addItems: vi.fn().mockResolvedValue(addedCount),
    abandonCart: vi.fn().mockResolvedValue(true),
    startCheckout: vi.fn().mockResolvedValue({ kind: 'redirecting' }),
    navigate: vi.fn(),
  };
}

const submit = (deps: ReturnType<typeof makeDeps>) =>
  submitRegistrationCartCheckout({
    showId: 'show-1',
    ownerResolution: { ok: true, ownerId: 'people-1' },
    exhibitorProfileId: 'profile-1',
    classSelections: [
      {
        dogId: 'dog-1',
        trialId: 'trial-1',
        selectedClasses: [{ classId: 'class-1' }, { classId: 'class-2' }],
      },
    ],
    handlerAssignments: {},
    classes: [{ id: 'class-1' }, { id: 'class-2' }],
    showFeeInfo: { preEntryFee: '25', startDate: '2099-05-01' },
    deps,
  });

describe('submitRegistrationCartCheckout bulk fill (MYK9-3892)', () => {
  it('adds every line in one addItems call and opens checkout with them', async () => {
    const deps = makeDeps(2);

    await expect(submit(deps)).resolves.toEqual({ kind: 'redirecting' });

    const lines = [
      { dogId: 'dog-1', classId: 'class-1', entryFeeCents: 2500 },
      { dogId: 'dog-1', classId: 'class-2', entryFeeCents: 2500 },
    ];
    expect(deps.clearCart).toHaveBeenCalledTimes(1);
    expect(deps.addItems).toHaveBeenCalledTimes(1);
    expect(deps.addItems).toHaveBeenCalledWith(lines);
    expect(deps.addItem).not.toHaveBeenCalled();
    expect(deps.startCheckout).toHaveBeenCalledWith(lines);
  });

  it('abandons the cart and stops when only some lines went in', async () => {
    const deps = makeDeps(1);

    await expect(submit(deps)).rejects.toThrow('Failed to add entry');

    expect(deps.abandonCart).toHaveBeenCalledTimes(1);
    expect(deps.startCheckout).not.toHaveBeenCalled();
  });

  it('leaves the cart alone when no line went in', async () => {
    const deps = makeDeps(0);

    await expect(submit(deps)).rejects.toThrow('Failed to add entry');

    expect(deps.abandonCart).not.toHaveBeenCalled();
    expect(deps.startCheckout).not.toHaveBeenCalled();
  });
});
