import { describe, expect, it } from 'vitest';
import { OWNER_HANDLER_FALLBACK_LABEL } from '@/types/show-registration-types';
import { registrationToCartItems } from './registrationToCartItems';

describe('registrationToCartItems', () => {
  it('maps one selected class to a cart item with fee, handler, and jump height', () => {
    const items = registrationToCartItems(
      [
        {
          dogId: 'dog-1',
          trialId: 'trial-1',
          selectedClasses: [{ classId: 'class-1', jumpHeight: '16' }],
        },
      ],
      {
        'dog-1|class-1': { handlerId: 'handler-1', handlerName: 'Pat Handler', isOwner: false },
      },
      [{ id: 'class-1' }],
      {
        preEntryFee: '25',
        dayOfShowFee: '30',
        startDate: '2099-05-01',
      }
    );

    expect(items).toEqual([
      {
        dogId: 'dog-1',
        classId: 'class-1',
        handlerId: 'handler-1',
        handlerName: 'Pat Handler',
        jumpHeight: '16',
        entryFeeCents: 2500,
      },
    ]);
  });

  it('maps selections across multiple dogs to separate cart items', () => {
    const items = registrationToCartItems(
      [
        {
          dogId: 'dog-1',
          trialId: 'trial-1',
          selectedClasses: [{ classId: 'class-1' }],
        },
        {
          dogId: 'dog-2',
          trialId: 'trial-1',
          selectedClasses: [{ classId: 'class-2', jumpHeight: '20' }],
        },
      ],
      {
        'dog-2|class-2': { handlerId: 'handler-2', handlerName: 'Riley Handler', isOwner: false },
      },
      [{ id: 'class-1' }, { id: 'class-2' }],
      {
        preEntryFee: '25',
        startDate: '2099-05-01',
      }
    );

    expect(items).toEqual([
      {
        dogId: 'dog-1',
        classId: 'class-1',
        handlerId: undefined,
        jumpHeight: undefined,
        entryFeeCents: 2500,
      },
      {
        dogId: 'dog-2',
        classId: 'class-2',
        handlerId: 'handler-2',
        handlerName: 'Riley Handler',
        jumpHeight: '20',
        entryFeeCents: 2500,
      },
    ]);
  });

  it('uses the show pre-entry fee when a selected class is missing from loaded classes', () => {
    const items = registrationToCartItems(
      [
        {
          dogId: 'dog-1',
          trialId: 'trial-1',
          selectedClasses: [{ classId: 'missing-class' }],
        },
      ],
      {},
      [],
      {
        preEntryFee: '27.50',
        startDate: '2099-05-01',
      }
    );

    expect(items).toEqual([
      {
        dogId: 'dog-1',
        classId: 'missing-class',
        handlerId: undefined,
        jumpHeight: undefined,
        entryFeeCents: 2750,
      },
    ]);
  });

  it('returns no cart items when there are no selected classes', () => {
    const items = registrationToCartItems(
      [
        {
          dogId: 'dog-1',
          trialId: 'trial-1',
          selectedClasses: [],
        },
      ],
      {},
      [{ id: 'class-1' }],
      {
        preEntryFee: '25',
        startDate: '2099-05-01',
      }
    );

    expect(items).toEqual([]);
  });

  describe('MYK9-2672 handler name', () => {
    const run = (handler: { handlerId: string; handlerName: string; isOwner: boolean }) =>
      registrationToCartItems(
        [{ dogId: 'dog-1', trialId: 'trial-1', selectedClasses: [{ classId: 'class-1' }] }],
        { 'dog-1|class-1': handler },
        [{ id: 'class-1' }],
        { preEntryFee: '25', startDate: '2099-05-01' }
      );

    it('sends a typed name with no handler id', () => {
      const [item] = run({ handlerId: '', handlerName: 'Johnny Smith', isOwner: false });
      expect(item).toMatchObject({ handlerName: 'Johnny Smith' });
      expect(item?.handlerId).toBeUndefined();
    });

    it('sends the owner name and id when the owner handles', () => {
      const [item] = run({ handlerId: 'owner-1', handlerName: 'Test Exhibitor6', isOwner: true });
      expect(item).toMatchObject({ handlerId: 'owner-1', handlerName: 'Test Exhibitor6' });
    });

    it('keeps "Decide at the show" (owner id plus owner name) distinct from a typed name', () => {
      const decideLater = run({
        handlerId: 'owner-1',
        handlerName: 'Test Exhibitor6',
        isOwner: true,
      });
      const typed = run({ handlerId: '', handlerName: 'Johnny Smith', isOwner: false });
      expect(decideLater[0]?.handlerId).toBe('owner-1');
      expect(typed[0]?.handlerId).toBeUndefined();
    });

    it('sends no name for the UI fallback label when an id is set, so fulfillment looks the person up', () => {
      const [item] = run({
        handlerId: 'owner-1',
        handlerName: OWNER_HANDLER_FALLBACK_LABEL,
        isOwner: true,
      });
      expect(item?.handlerId).toBe('owner-1');
      expect(item).not.toHaveProperty('handlerName');
    });

    it('still sends a typed name that happens to equal the label (no id)', () => {
      const [item] = run({
        handlerId: '',
        handlerName: OWNER_HANDLER_FALLBACK_LABEL,
        isOwner: false,
      });
      expect(item).toMatchObject({ handlerName: OWNER_HANDLER_FALLBACK_LABEL });
    });

    it('sends no name when the handler name is blank', () => {
      const [item] = run({ handlerId: '', handlerName: '   ', isOwner: false });
      expect(item).not.toHaveProperty('handlerName');
    });
  });
});
