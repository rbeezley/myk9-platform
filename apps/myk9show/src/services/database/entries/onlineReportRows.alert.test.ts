/** MYK9-3849: a report printed from the online read still carries the dog's alert. */
import { describe, expect, it, vi } from 'vitest';

import { asOnlineReportRead } from './onlineReportRows';

const server = vi.hoisted(() => ({
  dogs: { data: null as unknown, error: null as unknown },
}));

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    from: (table: string) => ({
      select: () => ({
        in: () =>
          table === 'dogs'
            ? Promise.resolve(server.dogs)
            : { in: () => ({ order: () => ({ range: async () => ({ data: [], error: null }) }) }) },
      }),
    }),
  },
}));

const read = () =>
  asOnlineReportRead(
    Promise.resolve({ data: [{ id: 'e1', show_id: 's1', dog_id: 'd1', armband: '101' }] })
  );

describe("online report rows: the dog's alert", () => {
  it('adds the alert on file', async () => {
    server.dogs = { data: [{ id: 'd1', alert_behavior: 'Paws' }], error: null };

    expect((await read()).data?.[0]).toMatchObject({ dog_alert_behavior: 'Paws' });
  });

  it('still returns the rows when the database has no alert column', async () => {
    server.dogs = { data: null, error: { code: '42703' } };

    expect((await read()).data?.[0]).not.toHaveProperty('dog_alert_behavior');
  });
});
