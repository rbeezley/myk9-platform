import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { decideOnboardAuthorization, NOT_THIS_CLUBS_ADMIN_ERROR } from './onboardAuthorization';

// MYK9-2542: bank set-up stays with the club's own admins. `is_club_admin` (migration 156)
// matches only a club_admin role on this club, so a site admin who is not that club's admin
// reaches this decision with `false`.
describe('decideOnboardAuthorization', () => {
  it('lets this club’s admin through', () => {
    expect(decideOnboardAuthorization(true, null)).toEqual({ ok: true });
  });

  it('refuses a site admin who is not this club’s admin, with a plain message', () => {
    expect(decideOnboardAuthorization(false, null)).toEqual({
      ok: false,
      status: 403,
      error: 'Only this club’s admins can set up its bank account.',
    });
    expect(NOT_THIS_CLUBS_ADMIN_ERROR).not.toMatch(/your club/i);
  });

  it.each([null, undefined, 'true', 1])('refuses anything but a clean true (%j)', value => {
    expect(decideOnboardAuthorization(value, null)).toMatchObject({ ok: false, status: 403 });
  });

  it('answers a failed check as a backend error, not a refusal', () => {
    expect(decideOnboardAuthorization(true, { message: 'boom' })).toEqual({
      ok: false,
      status: 500,
      error: 'Authorization check failed',
    });
  });

  // The function is a `Deno.serve` module vitest cannot run, so its wiring is pinned here.
  it('the function asks only is_club_admin and answers through this decision', () => {
    const source = readFileSync(resolve(__dirname, 'index.ts'), 'utf8');
    expect(source).toContain("userClient.rpc('is_club_admin'");
    expect(source).not.toContain('is_site_admin');
    expect(source).toContain('decideOnboardAuthorization(isClubAdmin, clubAdminError)');
  });
});
