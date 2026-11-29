import { describe, expect, it } from 'vitest';
import { strayPublishedShowsCheck } from '../../../supabase/functions/_shared/strayShowChecks';
import { getDetailLinks } from './healthDetailLinks';

const SHOW_A = '11111111-1111-4111-8111-111111111111';
const SHOW_B = '22222222-2222-4222-8222-222222222222';
const PERSON_A = '33333333-3333-4333-8333-333333333333';
const PERSON_B = '44444444-4444-4444-8444-444444444444';

describe('getDetailLinks', () => {
  it('links each stray show by name to its show page, using the runner real detail', () => {
    const check = strayPublishedShowsCheck(
      {
        rows: [
          { id: SHOW_A, name: '[E2E MYK9-336] Past Due Fixture', location: null },
          { id: SHOW_B, name: 'Load 12 Trial', location: null },
        ],
      },
      '2026-11-29T00:00:00Z'
    );

    expect(getDetailLinks('stray_published_shows', check.detail)).toEqual([
      { label: '[E2E MYK9-336] Past Due Fixture', href: `/shows/${SHOW_A}` },
      { label: 'Load 12 Trial', href: `/shows/${SHOW_B}` },
    ]);
  });

  it('links each drifted person to their person page', () => {
    const detail = `2 people sign in with a different address than their record shows (e.g. ${PERSON_A}, ${PERSON_B})`;

    expect(getDetailLinks('sign_in_email_drift', detail)).toEqual([
      { label: 'Person 1', href: `/people/${PERSON_A}` },
      { label: 'Person 2', href: `/people/${PERSON_B}` },
    ]);
  });

  it('returns nothing when the detail does not parse, or the key has no links', () => {
    expect(getDetailLinks('stray_published_shows', 'the runner returned no rows')).toEqual([]);
    expect(getDetailLinks('sign_in_email_drift', 'every linked person matches')).toEqual([]);
    expect(getDetailLinks('migrations', `${SHOW_A} "x"`)).toEqual([]);
  });
});
