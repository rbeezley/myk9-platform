/**
 * MYK9-2862: unticking a dog on Step 1 takes its rows out of the held cart through the handler
 * the dog step calls, so the cart /cart pays from no longer holds them.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWizardHandlers } from './wizardHandlers';
import type { RegistrationWizardState } from './useRegistrationWizardState';
import { useCartStore } from '@/store/cartStore';
import type { CartWithDetails } from '@/store/cartStore.types';
import { notifications } from '@/lib/notifications';

vi.mock('./submitPaymentStep', () => ({ submitPaymentStep: vi.fn() }));
vi.mock('@/lib/notifications', () => ({
  notifications: { error: vi.fn(), success: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

const heldCart = (): CartWithDetails =>
  ({
    id: 'cart-1',
    show_id: 'show-1',
    exhibitor_id: 'exh-1',
    items: [
      { id: 'row-ace', dog_id: 'ace', class_id: 'c1', dog: { id: 'ace', name: 'Ace' } },
      { id: 'row-bree', dog_id: 'bree', class_id: 'c1', dog: { id: 'bree', name: 'Bree' } },
    ],
  }) as unknown as CartWithDetails;

function stateFor(mode: string, ensureCart = vi.fn()) {
  return {
    showId: 'show-1',
    exhibitorProfile: { id: 'exh-1' },
    currentWorkflowMode: mode,
    registrationData: { selectedDogs: ['ace', 'bree'] },
    ensureCart,
    setRegistrationData: vi.fn(),
    setClassSelections: vi.fn(),
    setHandlerAssignments: vi.fn(),
    setHandlerClashDeferred: vi.fn(),
  } as unknown as RegistrationWizardState;
}

// Stands in for the store's removeDogLines (pinned in cartStore.removeDogLines.test.ts),
// leaving the cart as the real one does: the dog's lines are gone.
const removeDogLines = vi.fn(async (dogIds: string[]) => {
  const cart = useCartStore.getState().cart!;
  useCartStore.setState({
    cart: { ...cart, items: cart.items.filter(i => !dogIds.includes(i.dog_id)) },
  });
  return true;
});

describe('handleDogSelectionChange and the held cart (MYK9-2862)', () => {
  beforeEach(() => {
    vi.mocked(notifications.error).mockClear();
    removeDogLines.mockClear();
    useCartStore.setState({ cart: heldCart(), isLoading: false, removeDogLines });
  });
  afterEach(() => {
    useCartStore.setState({ cart: null });
  });

  it("deselecting a dog removes its rows from the cart /cart pays from, and keeps the other dog's", async () => {
    await createWizardHandlers(stateFor('exhibitor')).handleDogSelectionChange(['bree']);

    expect(removeDogLines).toHaveBeenCalledWith(['ace']);
    expect(removeDogLines).toHaveBeenCalledTimes(1);
    expect(useCartStore.getState().cart!.items.map(i => i.dog_id)).toEqual(['bree']);
    expect(notifications.error).not.toHaveBeenCalled();
  });

  it('opens the held cart when a reload left the store empty', async () => {
    useCartStore.setState({ cart: null });
    const ensureCart = vi.fn(async () => {
      useCartStore.setState({ cart: heldCart() });
      return { kind: 'ready' as const, cart: heldCart() };
    });

    await createWizardHandlers(stateFor('exhibitor', ensureCart)).handleDogSelectionChange([
      'bree',
    ]);

    expect(ensureCart).toHaveBeenCalledWith('show-1', 'exh-1');
    expect(removeDogLines).toHaveBeenCalledWith(['ace']);
  });

  it('tells the exhibitor when the rows could not be removed', async () => {
    removeDogLines.mockResolvedValueOnce(false);

    await createWizardHandlers(stateFor('exhibitor')).handleDogSelectionChange(['bree']);

    expect(notifications.error).toHaveBeenCalledWith(
      "We couldn't take Ace's classes off your entry. Open your entry and remove them before you pay."
    );
  });

  it('leaves the cart alone on a staff surface, which keeps selections locally', async () => {
    await createWizardHandlers(stateFor('secretary_new')).handleDogSelectionChange(['bree']);

    expect(removeDogLines).not.toHaveBeenCalled();
  });
});
