/**
 * MYK9-3092 — the cart path of "Apply to all trials": each class goes in through the cart's own
 * addItem (the same write a chip tap makes), a refused add is reported rather than hidden, and
 * undo takes back exactly the rows the copy added.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import type { Dog } from '@/types/dog-types';
import type { ElementGroup, LevelInfo } from './ClassSelectionStep.types';

const { cartItems } = vi.hoisted(() => ({ cartItems: [] as unknown[] }));
vi.mock('@/store/cartStore', () => ({
  useCartStore: { getState: () => ({ cart: { items: cartItems } }) },
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { useClassCopy } from './useClassCopy';
import type { EnrichContext } from './ClassSelectionStep.enrich';

const level = (classId: string, over: Partial<LevelInfo> = {}): LevelInfo => ({
  classId,
  level: 'Novice',
  section: 'A',
  displayLabel: 'Novice A',
  isSelected: false,
  isAlreadyEntered: false,
  ...over,
});
const group = (levels: LevelInfo[]): ElementGroup => ({
  element: 'Container',
  fee: 30,
  levels,
  isSingleClass: false,
});

const dog = {
  id: 'dog',
  name: 'Rex',
  registrations: [
    {
      id: 'reg',
      organization: 'AKC',
      registeredName: 'Rex',
      breed: 'Beagle',
      registrationNumber: 'AKC123',
      status: 'Active',
    },
  ],
} as unknown as Dog;

const context = (): EnrichContext => ({
  availabilityOf: () => undefined,
  availabilityClasses: [],
  availabilityLoading: false,
  cartItems: [],
  classSelections: [{ dogId: 'dog', trialId: 't1', selectedClasses: [{ classId: 'a1' }] }],
  isStaff: false,
  isOwnAddress: true,
  selfPersonId: undefined,
  ownerAddressWarnOnly: false,
  secretaryContact: undefined,
  getExistingEntry: () => undefined,
  isWaitingOrDrawn: () => false,
  getReEntryBlockReason: () => null,
});

describe('useClassCopy cart flow (MYK9-3092)', () => {
  beforeEach(() => {
    cartItems.length = 0;
  });

  function setup(addItem: (item: { classId: string }) => Promise<boolean>, held = ['a1']) {
    const removeItem = vi.fn().mockResolvedValue(true);
    const onSelectionChange = vi.fn();
    const addingItemRef = { current: null as string | null };
    const hook = renderHook(() =>
      useClassCopy({
        showTrials: ['t1', 't2', 't3'].map(id => ({ id, registryId: 'AKC' })),
        groupsByTrial: new Map([
          ['t1', [group([level('a1')])]],
          ['t2', [group([level('b1')])]],
          ['t3', [group([level('c1')])]],
        ]),
        dogs: [dog],
        getContext: context,
        useCartFlow: true,
        isCartReady: true,
        onBlockedByCart: vi.fn(),
        classSelections: [
          { dogId: 'dog', trialId: 't1', selectedClasses: held.map(classId => ({ classId })) },
        ],
        onSelectionChange,
        addItem: addItem as never,
        removeItem,
        addingItemRef,
        expandTrials: vi.fn(),
      })
    );
    return { hook, removeItem, onSelectionChange, addingItemRef };
  }

  it('adds each class through the cart and reports one the cart refused', async () => {
    const addItem = vi.fn(async (item: { classId: string }) => item.classId !== 'c1');
    const { hook, onSelectionChange, addingItemRef } = setup(addItem);

    await act(() => hook.result.current.run('dog', 't1', 'all', ['t1', 't2', 't3']));

    expect(addItem).toHaveBeenCalledWith({ dogId: 'dog', classId: 'b1', entryFeeCents: 3000 });
    expect(addItem).toHaveBeenCalledWith({ dogId: 'dog', classId: 'c1', entryFeeCents: 3000 });
    expect(hook.result.current.result?.added.map(a => a.classId)).toEqual(['b1']);
    expect(hook.result.current.result?.skipped).toMatchObject([{ kind: 'failed', trialId: 't3' }]);
    const written = onSelectionChange.mock.calls[0]![0] as {
      selectedClasses: { classId: string }[];
    }[];
    expect(written[0]!.selectedClasses.map(c => c.classId)).toEqual(['a1', 'b1']);
    expect(addingItemRef.current).toBeNull();
  });

  it('undo removes only the rows the copy added', async () => {
    const { hook, removeItem, onSelectionChange, addingItemRef } = setup(
      async () => true,
      ['a1', 'b1', 'c1']
    );
    await act(() => hook.result.current.run('dog', 't1', 'all', ['t1', 't2', 't3']));
    cartItems.push(
      { id: 'row-b1', dog_id: 'dog', class_id: 'b1' },
      { id: 'row-c1', dog_id: 'dog', class_id: 'c1' },
      { id: 'row-a1', dog_id: 'dog', class_id: 'a1' }
    );

    await act(() => hook.result.current.undo());

    expect(removeItem.mock.calls.map(c => c[0])).toEqual(['row-b1', 'row-c1']);
    const written = onSelectionChange.mock.calls.at(-1)![0] as {
      selectedClasses: { classId: string }[];
    }[];
    expect(written[0]!.selectedClasses.map(c => c.classId)).toEqual(['a1']);
    expect(hook.result.current.result).toBeNull();
    expect(addingItemRef.current).toBeNull();
  });

  it('keeps a class selected when the cart refuses to take its row back off', async () => {
    const { hook, removeItem, onSelectionChange } = setup(async () => true, ['a1', 'b1', 'c1']);
    await act(() => hook.result.current.run('dog', 't1', 'all', ['t1', 't2', 't3']));
    cartItems.push(
      { id: 'row-b1', dog_id: 'dog', class_id: 'b1' },
      { id: 'row-c1', dog_id: 'dog', class_id: 'c1' }
    );
    removeItem.mockImplementation(async (id: string) => id !== 'row-b1');

    await act(() => hook.result.current.undo());

    const written = onSelectionChange.mock.calls.at(-1)![0] as {
      selectedClasses: { classId: string }[];
    }[];
    expect(written[0]!.selectedClasses.map(c => c.classId)).toEqual(['a1', 'b1']);
  });

  it('keeps cart and selections in step when the step closes mid-copy', async () => {
    let release: (ok: boolean) => void = () => undefined;
    const addItem = vi.fn(async (item: { classId: string }) =>
      item.classId === 'b1' ? true : new Promise<boolean>(resolve => (release = resolve))
    );
    const { hook, removeItem, onSelectionChange } = setup(addItem);

    let running: Promise<void> = Promise.resolve();
    act(() => {
      running = hook.result.current.run('dog', 't1', 'all', ['t1', 't2', 't3']);
    });
    await waitFor(() => expect(addItem).toHaveBeenCalledTimes(2));
    cartItems.push({ id: 'row-c1', dog_id: 'dog', class_id: 'c1' });
    hook.unmount();
    await act(async () => {
      release(true);
      await running;
    });

    // b1 was written and recorded while the step was open; the in-flight c1 was taken back off.
    expect(onSelectionChange).toHaveBeenCalledTimes(1);
    expect(removeItem).toHaveBeenCalledWith('row-c1');
  });

  it('does nothing while the cart is still opening', async () => {
    const addItem = vi.fn().mockResolvedValue(true);
    const blocked = vi.fn();
    const { result } = renderHook(() =>
      useClassCopy({
        showTrials: [{ id: 't1' }],
        groupsByTrial: new Map(),
        dogs: [],
        getContext: context,
        useCartFlow: true,
        isCartReady: false,
        onBlockedByCart: blocked,
        classSelections: [],
        onSelectionChange: vi.fn(),
        addItem,
        removeItem: vi.fn(),
        addingItemRef: { current: null },
        expandTrials: vi.fn(),
      })
    );
    await act(() => result.current.run('dog', 't1', 'all', ['t1']));
    expect(blocked).toHaveBeenCalledOnce();
    expect(addItem).not.toHaveBeenCalled();
  });
});
