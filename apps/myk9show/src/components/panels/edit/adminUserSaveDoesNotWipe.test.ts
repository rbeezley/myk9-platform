/**
 * MYK9-570 round-2 review, P1. A save from `/admin/users` was destroying the two
 * columns the whole feature reads.
 *
 * `/admin/users` loads through the `get_admin_user_list` RPC, whose TABLE
 * signature carries no `date_of_birth` and no `junior_handler_numbers`. Those
 * arrive as `undefined`, become `''` and `{}` in the form, and were then emitted
 * UNCONDITIONALLY on save — so a site admin correcting a phone number wrote
 * `date_of_birth = null` and `junior_handler_numbers = {}` over real data.
 *
 * This runs the REAL chain, every hop, because that is where the bug lived: the
 * round-1 test asserted `buildUserEditSavePayload` "omits them when the panel did
 * not produce them", which is true of that function alone and false of the
 * pipeline feeding it (LESSON last-hop-drop, pointing the other way).
 */
import { describe, expect, it } from 'vitest';
import { mapDbUserToUser, mapUserToDbUpdate } from '@/hooks/queries/useUsersQuery';
import { buildUserEditSavePayload } from '@/components/users/UserDetails/userEditSavePayload';
import { formDataToUser, userEditFormSchema, userToFormData } from './UserEditPanel.helpers';
import type { UserFormData } from './UserEditPanel.types';

/**
 * Exactly the columns `get_admin_user_list` returns, read from
 * `pg_get_function_result` on the live database. Deliberately NOT a full people
 * row — the narrowness is the whole point.
 */
const ADMIN_LIST_ROW = {
  id: 'person-1',
  first_name: 'Mariana',
  last_name: 'Rivera',
  email: 'mariana@example.com',
  phone: '555-0199',
  status: 'active',
  profile_image: null,
  deleted_at: null,
  deleted_by: null,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

/**
 * A row that (wrongly) still carries the two values, as a pre-MYK9-664 people
 * row did. MYK9-664 moved them to `people_private`; the editor must not seed
 * from them even if some read hands them over.
 */
const ROW_CARRYING_PII = {
  ...ADMIN_LIST_ROW,
  street_address: '1 Main St',
  city: 'Springfield',
  state: 'IL',
  zip_code: '62701',
  country: 'USA',
  auth_user_id: 'auth-1',
  date_of_birth: '2011-03-04',
  junior_handler_numbers: { AKC: '7654321' },
};

/** RPC row → mapper → form → back → payload → database update. */
function saveThrough(
  row: Record<string, unknown>,
  edit: (form: UserFormData) => UserFormData = form => form
) {
  const user = mapDbUserToUser(row as Parameters<typeof mapDbUserToUser>[0]);
  const opened = userToFormData(user);
  return mapUserToDbUpdate(buildUserEditSavePayload(formDataToUser(edit(opened), opened)));
}

describe('a save from /admin/users does not wipe what it never loaded', () => {
  it('emits neither junior column when the row did not carry them', () => {
    const update = saveThrough(ADMIN_LIST_ROW, form => ({ ...form, phone: '555-0200' }));

    expect('date_of_birth' in update, 'a phone edit must not touch the date of birth').toBe(false);
    expect('junior_handler_numbers' in update).toBe(false);
    // The edit itself still lands.
    expect(update.phone).toBe('555-0200');
  });

  it('never seeds the stored values into the form, so it never sends them back (MYK9-664)', () => {
    const user = mapDbUserToUser(ROW_CARRYING_PII as Parameters<typeof mapDbUserToUser>[0]);
    const form = userToFormData(user);
    expect(form.dateOfBirth).toBe('');
    expect(form.juniorHandlerNumbers).toEqual({});

    const update = saveThrough(ROW_CARRYING_PII);
    expect('date_of_birth' in update).toBe(false);
    expect('junior_handler_numbers' in update).toBe(false);
  });

  it('lets an admin SET a date of birth on a row that arrived without one', () => {
    // Not emitting an untouched field must not become "never emit it" — the
    // whole point of the field is that someone can fill it in.
    const update = saveThrough(ADMIN_LIST_ROW, form => ({
      ...form,
      dateOfBirth: '2011-03-04',
      juniorHandlerNumbers: { AKC: '7654321' },
    }));
    expect(update.date_of_birth).toBe('2011-03-04');
    expect(update.junior_handler_numbers).toEqual({ AKC: '7654321' });
  });

  it('typing ONLY the AKC number does not drag the date of birth in with it', () => {
    // The two fields are gated independently. A single all-or-nothing flag over
    // both meant that filling one on a surface that loaded neither wrote the
    // other back as blank — and a null date of birth makes `deriveJuniorStatus`
    // return 'unknown', so the number just entered would never print. The
    // feature would have destroyed its own precondition on its own admin screen.
    const update = saveThrough(ADMIN_LIST_ROW, form => ({
      ...form,
      juniorHandlerNumbers: { AKC: '1234567' },
    }));

    expect(update.junior_handler_numbers).toEqual({ AKC: '1234567' });
    expect('date_of_birth' in update, 'the untouched date of birth must not be emitted').toBe(
      false
    );
  });

  it('typing ONLY the date of birth does not drag the number map in with it', () => {
    const update = saveThrough(ADMIN_LIST_ROW, form => ({ ...form, dateOfBirth: '2011-03-04' }));

    expect(update.date_of_birth).toBe('2011-03-04');
    expect('junior_handler_numbers' in update, 'the untouched map must not be emitted').toBe(false);
  });

  it('a blank form cannot clear what the editor cannot see', () => {
    // Write-only: blank means "keep what is on file". A manager saving a phone
    // number must never send a null date of birth over a stored one.
    const update = saveThrough(ROW_CARRYING_PII, form => ({
      ...form,
      dateOfBirth: '',
      juniorHandlerNumbers: { AKC: '  ', UKC: '' },
    }));
    expect('date_of_birth' in update).toBe(false);
    expect('junior_handler_numbers' in update).toBe(false);
  });
});

describe('a save does not wipe an address it did not change (MYK9-3507)', () => {
  const ADDRESS_COLUMNS = ['street_address', 'city', 'state', 'zip_code'];

  it('a name change from a roster row carries no address columns', () => {
    const update = saveThrough(ADMIN_LIST_ROW, form => ({ ...form, lastName: 'Rivero' }));

    expect(update.last_name).toBe('Rivero');
    for (const column of ADDRESS_COLUMNS) expect(update).not.toHaveProperty(column);
  });

  it('clearing a loaded address on purpose still clears it', () => {
    const update = saveThrough(ROW_CARRYING_PII, form => ({
      ...form,
      address: '',
      city: '',
      state: '',
      zipCode: '',
    }));

    for (const column of ADDRESS_COLUMNS) expect(update).toHaveProperty(column, '');
  });

  it('sends only the address part that changed', () => {
    const update = saveThrough(ROW_CARRYING_PII, form => ({ ...form, zipCode: '62702' }));

    expect(update.zip_code).toBe('62702');
    expect(update).not.toHaveProperty('street_address');
    expect(update).not.toHaveProperty('city');
  });

  it('lets a name change save over a partial address, and still checks an edited one', () => {
    const opened = userToFormData({ firstName: 'Mariana', lastName: 'Rivera', zipCode: '62701' });
    const schema = userEditFormSchema(opened);

    expect(schema.safeParse({ ...opened, lastName: 'Rivero' }).success).toBe(true);
    expect(schema.safeParse({ ...opened, zipCode: '62702' }).success).toBe(false);
  });
});
