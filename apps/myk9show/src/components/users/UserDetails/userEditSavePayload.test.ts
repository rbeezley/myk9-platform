/**
 * MYK9-570 round-1 review. The secretary's person edit sends a HAND-LISTED
 * payload, so a column the panel collects but the list does not name is dropped
 * with nothing to show for it — the form keeps the value on screen and the save
 * reports success. That is what happened to the junior handler fields.
 */
import { describe, expect, it } from 'vitest';
import { buildSavedFormDataUpdates, buildUserEditSavePayload } from './userEditSavePayload';

describe('buildUserEditSavePayload', () => {
  it('forwards the junior handler fields the panel collects', () => {
    expect(
      buildUserEditSavePayload({
        firstName: 'Mariana',
        dateOfBirth: '2011-03-04',
        juniorHandlerNumbers: { AKC: '7654321', ASCA: 'ASCA-9' },
      })
    ).toMatchObject({
      dateOfBirth: '2011-03-04',
      juniorHandlerNumbers: { AKC: '7654321', ASCA: 'ASCA-9' },
    });
  });

  it('omits them entirely when the panel did not produce them', () => {
    // `undefined` must not become `null`: that would clear a stored date of
    // birth on any save from a surface that does not edit it.
    const payload = buildUserEditSavePayload({ firstName: 'Mariana' });
    expect('dateOfBirth' in payload).toBe(false);
    expect('juniorHandlerNumbers' in payload).toBe(false);
  });

  it('forwards a cleared date of birth as an empty string, not as absent', () => {
    expect(buildUserEditSavePayload({ dateOfBirth: '' })).toMatchObject({ dateOfBirth: '' });
  });

  it('never carries derived or display-only fields into a people update', () => {
    const payload = buildUserEditSavePayload({
      firstName: 'Mariana',
      name: 'Mariana Rivera',
      dogs: ['dog-1'],
      roles: [],
      status: 'suspended',
    });
    for (const forbidden of ['name', 'dogs', 'roles', 'status']) {
      expect(forbidden in payload, `${forbidden} must not reach a people UPDATE`).toBe(false);
    }
  });

  it('falls back to streetAddress and leaves absent location fields out (MYK9-3507)', () => {
    expect(buildUserEditSavePayload({ streetAddress: '1 Main St' })).toEqual({
      address: '1 Main St',
    });
  });

  it('forwards a location field cleared on purpose', () => {
    expect(buildUserEditSavePayload({ address: '', city: '' })).toEqual({ address: '', city: '' });
  });
});

describe('buildUserEditSavePayload, judge affiliation (MYK9-2292)', () => {
  it('forwards the affiliation, including a cleared one', () => {
    expect(buildUserEditSavePayload({ judgeAffiliation: 'Region 4' })).toMatchObject({
      judgeAffiliation: 'Region 4',
    });
    expect(buildUserEditSavePayload({ judgeAffiliation: '' })).toMatchObject({
      judgeAffiliation: '',
    });
  });

  it('omits it when the panel did not produce one, so a save never clears it', () => {
    expect('judgeAffiliation' in buildUserEditSavePayload({ firstName: 'Jane' })).toBe(false);
  });
});

// MYK9-3519: the panel uploads the photo; this hand-listed payload must not drop its address.
describe('person photo', () => {
  const url = 'https://cdn.test/images/profiles/u/1-me.jpg';

  it('forwards the uploaded address to the update and to the page', () => {
    expect(buildUserEditSavePayload({ profileImage: url })).toEqual({ profileImage: url });
    expect(buildSavedFormDataUpdates({ profileImage: url })).toEqual({ photo: url });
  });
});
