import { describe, expect, it } from 'vitest';
import { exhibitorEmailRecipient } from './exhibitorEmailRecipient';

// MYK9-2506. Server twin: supabase/functions/send-email/exhibitorRecipient.test.ts.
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
