import { describe, expect, it } from 'vitest';
import { exhibitorEmailRecipient, groupEntriesByEmailRecipient } from './exhibitorEmailRecipient';

// MYK9-2506. Server twin: supabase/functions/_shared/exhibitorRecipient.test.ts.
describe('exhibitorEmailRecipient', () => {
  it('names the dog owner, not the handler, when they differ', () => {
    const entry = {
      ownerName: ' Owen Owner ',
      ownerEmail: ' owen@test.com ',
      handlerName: 'Hannah Handler',
    };
    expect(exhibitorEmailRecipient(entry)).toEqual({
      name: 'Owen Owner',
      email: 'owen@test.com',
    });
  });

  it('reports an unknown address as null', () => {
    expect(exhibitorEmailRecipient({ ownerName: 'Owen Owner', ownerEmail: '  ' })).toEqual({
      name: 'Owen Owner',
      email: null,
    });
  });

  it('reports no entry as an unknown recipient', () => {
    expect(exhibitorEmailRecipient(undefined)).toEqual({ name: null, email: null });
  });
});

describe('groupEntriesByEmailRecipient', () => {
  const owen = { id: 'e1', ownerId: 'p-owen', ownerName: 'Owen', ownerEmail: 'owen@test.com' };
  const olive = { id: 'e2', ownerId: 'p-olive', ownerName: 'Olive', ownerEmail: 'olive@test.com' };

  it('gives each owner their own group holding only their dogs', () => {
    const groups = groupEntriesByEmailRecipient([owen, olive, { ...owen, id: 'e3' }]);
    expect(groups).toEqual([
      { name: 'Owen', email: 'owen@test.com', entries: [owen, { ...owen, id: 'e3' }] },
      { name: 'Olive', email: 'olive@test.com', entries: [olive] },
    ]);
  });

  it('keeps two owners apart even when they share an address', () => {
    const groups = groupEntriesByEmailRecipient([owen, { ...olive, ownerEmail: 'OWEN@test.com' }]);
    expect(groups).toHaveLength(2);
  });

  it('groups by address when the owner id is unknown', () => {
    const groups = groupEntriesByEmailRecipient([
      { ownerName: 'A', ownerEmail: 'a@test.com' },
      { ownerName: 'A', ownerEmail: ' A@test.com ' },
    ]);
    expect(groups).toHaveLength(1);
  });
});
