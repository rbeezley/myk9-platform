// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * MYK9-2672 wiring pins: the handler NAME travels cart item -> line snapshot -> entry.
 * The SQL runs only in CI (supabase/tests/myk9_2672_online_entry_handler_name_test.sql);
 * this pins the hops a later redefinition of the two functions could silently drop.
 */
const migration = readFileSync(
  resolve(
    __dirname,
    '../../../../../supabase/migrations/20261203194700_myk9_2672_online_entry_handler_name.sql'
  ),
  'utf8'
);

describe('online entry handler name wiring (MYK9-2672)', () => {
  it('begin_cart_fulfillment copies handler_name from the cart line onto the snapshot', () => {
    expect(migration).toContain('trial_id, handler_id, handler_name,');
    expect(migration).toContain('i.handler_id, i.handler_name, i.jump_height');
  });

  it('fulfill_cart_line writes entries.handler from the line name, else the person the id names', () => {
    expect(migration).toContain("NULLIF(btrim(v_line.handler_name), '')");
    expect(migration).toContain('WHERE p.id = v_line.handler_id');
    expect(migration).toContain('SET handler = COALESCE(');
  });

  it('the snapshot stays immutable and the waitlist promotion names the handler', () => {
    expect(migration).toContain('NEW.handler_id, NEW.handler_name, NEW.jump_height');
    expect(migration).toContain('OLD.handler_id, OLD.handler_name, OLD.jump_height');
    expect(migration).toContain('entry_status, handler_id, handler)');
    expect(migration).toContain("SET LOCAL lock_timeout = '5s'");
  });

  it('the wait list carries the typed name: new column, six-argument add_to_waitlist, promote, paid path', () => {
    expect(migration).toContain('ALTER TABLE public.waitlist_entries');
    expect(migration).toContain(
      'DROP FUNCTION IF EXISTS public.add_to_waitlist(uuid, uuid, uuid, uuid, text);'
    );
    expect(migration).toContain('p_handler_name text DEFAULT NULL');
    expect(migration).toContain(
      'GRANT EXECUTE ON FUNCTION public.add_to_waitlist(uuid, uuid, uuid, uuid, text, text) TO authenticated, service_role;'
    );
    expect(migration).toContain("NULLIF(btrim(v_wl.handler_name), '')");
    expect(migration).toContain("IF v_outcome = 'waitlisted' AND v_waitlist IS NOT NULL");
  });

  it('a name change after checkout started severs the session', () => {
    expect(migration).toContain('AFTER UPDATE OF handler_name ON public.entry_cart_items');
  });
});
