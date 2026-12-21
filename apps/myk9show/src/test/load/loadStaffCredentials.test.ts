import { describe, expect, it } from 'vitest';
import { buildSessionAssignments } from './loadAssignments';
import { LOAD_SHOWS } from './loadFixture';
import { G9_NORMAL_SCENARIO } from './loadScenario';
import {
  assertScopedToOwnShow,
  assertStaffCredentialsComplete,
  resolveStaffCredentials,
  secretaryShowsNeeded,
  staffEmailForShow,
  staffPasswordEnvForShow,
} from './loadStaffCredentials';

function fullEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const show of LOAD_SHOWS) {
    env[staffPasswordEnvForShow(show.index)] = `pw-${show.index}`;
  }
  return env;
}

describe('per-show staff credentials', () => {
  it('needs one credential per show', () => {
    const resolved = resolveStaffCredentials(fullEnv());
    expect(resolved.credentials).toHaveLength(LOAD_SHOWS.length);
    expect(resolved.missing).toHaveLength(0);
    expect(new Set(resolved.credentials.map(c => c.email)).size).toBe(LOAD_SHOWS.length);
    expect(new Set(resolved.credentials.map(c => c.showId)).size).toBe(LOAD_SHOWS.length);
  });

  it('keeps the canonical secretary on the original show', () => {
    // Show 0 is unchanged so every prior measurement against it stays comparable.
    expect(staffEmailForShow(0)).toBe('secretary@myk9t.com');
    expect(staffPasswordEnvForShow(0)).toBe('E2E_SECRETARY_PASSWORD');
    expect(staffEmailForShow(1)).toBe('load-secretary-1@myk9t.com');
    expect(staffPasswordEnvForShow(1)).toBe('E2E_LOAD_SECRETARY_1_PASSWORD');
  });

  it('reports every missing credential rather than only the first', () => {
    const env = fullEnv();
    delete env[staffPasswordEnvForShow(1)];
    delete env[staffPasswordEnvForShow(3)];
    const resolved = resolveStaffCredentials(env);
    expect(resolved.missing.map(m => m.showIndex)).toEqual([1, 3]);
  });

  it('refuses to start when a credential is missing', () => {
    const env = fullEnv();
    delete env[staffPasswordEnvForShow(2)];
    expect(() => assertStaffCredentialsComplete(resolveStaffCredentials(env))).toThrow(
      /not provisioned[\s\S]*load-secretary-2@myk9t\.com/
    );
  });

  it('names the environment variable so the fix is obvious', () => {
    const env = fullEnv();
    delete env[staffPasswordEnvForShow(2)];
    expect(() => assertStaffCredentialsComplete(resolveStaffCredentials(env))).toThrow(
      /E2E_LOAD_SECRETARY_2_PASSWORD/
    );
  });

  it('passes silently when every credential is present', () => {
    expect(() => assertStaffCredentialsComplete(resolveStaffCredentials(fullEnv()))).not.toThrow();
  });
});

describe('scope verification against the database', () => {
  function scopes(overrides: Record<number, string[]> = {}) {
    return LOAD_SHOWS.map(show => ({
      showIndex: show.index,
      email: staffEmailForShow(show.index),
      manageableShowIds: overrides[show.index] ?? [show.showId],
    }));
  }

  it('accepts a credential that manages exactly its own show', () => {
    expect(() => assertScopedToOwnShow(scopes())).not.toThrow();
  });

  it('accepts the canonical secretary with unrelated shows from the same club', () => {
    expect(() =>
      assertScopedToOwnShow(
        scopes({
          0: [
            '75e078e9-81c3-46f0-aedd-94acfe15d353',
            'bcf76812-8b70-4412-bc2b-a8f1407a18e6',
            LOAD_SHOWS[0].showId,
            'f3360000-0000-0000-0000-000000000001',
          ],
        })
      )
    ).not.toThrow();
  });

  it('still rejects another load show when unrelated shows are also present', () => {
    expect(() =>
      assertScopedToOwnShow(
        scopes({
          0: [LOAD_SHOWS[0].showId, 'unrelated-show', LOAD_SHOWS[1].showId],
        })
      )
    ).toThrow(/must manage exactly/);
  });

  it('rejects unrelated shows without the assigned load show', () => {
    expect(() => assertScopedToOwnShow(scopes({ 0: ['unrelated-show'] }))).toThrow(
      /must manage exactly/
    );
  });

  it('rejects a credential that manages every fixture show', () => {
    // The failure mode this exists to catch: one club-level secretary across all
    // four shows, which is what the runner did before per-show credentials and
    // what `is_trial_secretary(s.club_id)` would still produce on a shared club.
    const everything = LOAD_SHOWS.map(show => show.showId);
    expect(() => assertScopedToOwnShow(scopes({ 1: everything }))).toThrow(
      /not scoped to one show/
    );
  });

  it('rejects a credential that manages the wrong show', () => {
    expect(() => assertScopedToOwnShow(scopes({ 2: [LOAD_SHOWS[0].showId] }))).toThrow(
      /must manage exactly/
    );
  });

  it('rejects a credential that manages nothing', () => {
    // A grant that never landed reads as an empty scope, not an error, so an
    // unasserted run would simply fail every workflow with no explanation.
    expect(() => assertScopedToOwnShow(scopes({ 3: [] }))).toThrow(/must manage exactly/);
  });

  it('reports every mis-scoped credential at once', () => {
    const everything = LOAD_SHOWS.map(show => show.showId);
    let message = '';
    try {
      assertScopedToOwnShow(scopes({ 1: everything, 2: [] }));
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain('load-secretary-1@myk9t.com');
    expect(message).toContain('load-secretary-2@myk9t.com');
  });
});

describe('secretary browser sign-ins per shard (MYK9-3343)', () => {
  const assignments = buildSessionAssignments(G9_NORMAL_SCENARIO);

  it('signs a secretary in for every show that has staff sessions', () => {
    expect(secretaryShowsNeeded(assignments)).toEqual(LOAD_SHOWS.map(show => show.index));
  });

  it('signs in only the shows a shard acts on, and no exhibitor', () => {
    const showOneOnly = assignments.filter(
      session => session.target.showIndex === 1 && session.role === 'secretary'
    );
    expect(secretaryShowsNeeded(showOneOnly)).toEqual([1]);
    expect(
      secretaryShowsNeeded(assignments.filter(session => session.role === 'exhibitor'))
    ).toEqual([]);
  });

  it('every staff session finds the credential of its own show', () => {
    const resolved = resolveStaffCredentials(fullEnv());
    for (const session of assignments.filter(candidate => candidate.role === 'secretary')) {
      const credential = resolved.credentials.find(
        candidate => candidate.showIndex === session.target.showIndex
      );
      expect(credential?.email).toBe(staffEmailForShow(session.target.showIndex));
    }
  });
});
