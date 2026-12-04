import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ResultsClassRow } from './buildResultsClassRows';
import {
  canReleaseRow,
  getReleaseTick,
  OFFLINE_RELEASE_REASON,
  releaseClassRow,
  type ReleaseClassRowDeps,
} from './releaseClassRow';

const server = vi.hoisted(() => ({
  read: vi.fn<(classId: string) => Promise<string | null>>(),
  unsynced: vi.fn<(classId: string) => Promise<boolean>>(),
}));
vi.mock('@/features/show-map/resultsVerifiedMutations', () => ({
  readServerResultsVerifiedAt: server.read,
}));
vi.mock('./useClassUnsyncedScores', () => ({ classHasUnsyncedScores: server.unsynced }));

beforeEach(() => {
  server.read.mockReset();
  server.read.mockResolvedValue('2026-10-10T15:45:00Z');
  server.unsynced.mockReset();
  server.unsynced.mockResolvedValue(false);
});

const row = (over: Partial<ResultsClassRow>): ResultsClassRow =>
  ({
    id: 'c1',
    trialId: 't1',
    phase: 'ready-to-release',
    releasedAt: null,
    statusCompleted: true,
    resultsCanonical: 'abc',
    ...over,
  }) as unknown as ResultsClassRow;

describe('the tickable rule is the single-class Release rule', () => {
  it('lets a checked class release', () => {
    expect(canReleaseRow(row({ phase: 'ready-to-release' }))).toBe(true);
  });

  it('lets a completed class with results on this device be checked and released', () => {
    expect(canReleaseRow(row({ phase: 'needs-checking' }))).toBe(true);
  });

  it('holds a class that is not marked complete or has no results on this device', () => {
    expect(canReleaseRow(row({ phase: 'needs-checking', statusCompleted: false }))).toBe(false);
    expect(canReleaseRow(row({ phase: 'needs-checking', resultsCanonical: null }))).toBe(false);
  });

  it('has no Release for any other phase or an already released class', () => {
    for (const phase of [
      'in-ring',
      'not-started',
      'needs-coin-flip',
      'released',
      'needs-initials',
      'done',
      'release-unknown',
    ] as const) {
      expect(canReleaseRow(row({ phase }))).toBe(false);
    }
    expect(canReleaseRow(row({ releasedAt: '2026-10-10T15:00:00Z' }))).toBe(false);
  });

  it('gives a releasable class a live box online and a disabled one with the reason offline', () => {
    expect(getReleaseTick(row({}), true)).toEqual({ kind: 'tick' });
    expect(getReleaseTick(row({}), false)).toEqual({
      kind: 'disabled',
      reason: OFFLINE_RELEASE_REASON,
    });
    expect(getReleaseTick(row({ phase: 'done' }), true)).toEqual({ kind: 'none' });
  });
});

const depsWith = (over: Partial<ReleaseClassRowDeps>): ReleaseClassRowDeps => ({
  showId: 's1',
  verification: { verifyAsync: vi.fn().mockResolvedValue(undefined), refreshClass: vi.fn() },
  release: { mutateAsync: vi.fn().mockResolvedValue({ released: ['c1'] }) },
  checkChanged: () => false,
  verifyBlockedReason: null,
  releaseBlockedReason: null,
  ...over,
});

describe('releaseClassRow outcomes', () => {
  it('a rejected release write is a failed outcome with the retry message', async () => {
    const outcome = await releaseClassRow(
      row({}),
      depsWith({ release: { mutateAsync: vi.fn().mockRejectedValue(new Error('boom')) } })
    );
    expect(outcome).toEqual({
      kind: 'failed',
      message: 'Could not post the results. Try Post again.',
    });
  });

  it('a quiet verify failure carries its reason in the outcome; not quiet leaves it to the toast', async () => {
    const verifyAsync = vi
      .fn()
      .mockRejectedValue(new Error('The scores changed. Check them again.'));
    const quiet = await releaseClassRow(
      row({ phase: 'needs-checking' }),
      depsWith({ verification: { verifyAsync, refreshClass: vi.fn() }, quietVerify: true })
    );
    expect(verifyAsync).toHaveBeenCalledWith(expect.objectContaining({ classId: 'c1' }), {
      quiet: true,
    });
    expect(quiet).toEqual({ kind: 'failed', message: 'The scores changed. Check them again.' });

    const loud = await releaseClassRow(
      row({ phase: 'needs-checking' }),
      depsWith({ verification: { verifyAsync, refreshClass: vi.fn() } })
    );
    expect(loud).toMatchObject({ kind: 'failed', toasted: true });
  });
});

const RETRY_POST = 'Could not post the results. Try Post again.';
const CHECKED_NOT_POSTED = 'The scores are checked, not posted yet.';

/**
 * MYK9-1031 part 2b, MYK9-2072: Post saves the check if it is owed, asks the SERVER whether the
 * class is checked, looks again for a correction still waiting to sync, and only then queues the
 * release. These pin each refusal and the words it says; Show Desk's focused class calls this path.
 */
describe('releaseClassRow preflight', () => {
  it('saves the check for the current results, asks the server, re-checks sync, then releases', async () => {
    const deps = depsWith({});
    const outcome = await releaseClassRow(row({ phase: 'needs-checking' }), deps);

    expect(outcome).toEqual({ kind: 'released', announce: true });
    expect(deps.verification.verifyAsync).toHaveBeenCalledWith({
      classId: 'c1',
      trialId: 't1',
      showId: 's1',
      canonical: 'abc',
    });
    expect(deps.release.mutateAsync).toHaveBeenCalledWith({ classIds: ['c1'], showId: 's1' });
    const order = [
      vi.mocked(deps.verification.verifyAsync).mock.invocationCallOrder[0],
      server.read.mock.invocationCallOrder[0],
      server.unsynced.mock.invocationCallOrder[0],
      vi.mocked(deps.release.mutateAsync).mock.invocationCallOrder[0],
    ];
    expect(order).toEqual([...order].sort((a, b) => a! - b!));
    expect(server.read).toHaveBeenCalledWith('c1');
    expect(server.unsynced).toHaveBeenCalledWith('c1');
  });

  it('an already checked class saves no check, and says nothing about one on failure', async () => {
    const deps = depsWith({
      release: { mutateAsync: vi.fn().mockRejectedValue(new Error('offline')) },
    });
    const outcome = await releaseClassRow(row({}), deps);

    expect(deps.verification.verifyAsync).not.toHaveBeenCalled();
    expect(outcome).toEqual({ kind: 'failed', message: RETRY_POST });
  });

  it('does not release when the check is refused (MK015: the scores moved)', async () => {
    const deps = depsWith({
      verification: {
        verifyAsync: vi.fn().mockRejectedValue({ code: 'MK015', message: 'changed' }),
        refreshClass: vi.fn(),
      },
    });
    const outcome = await releaseClassRow(row({ phase: 'needs-checking' }), deps);

    // The verify mutation told the user already; nothing is read or queued after it.
    expect(outcome).toEqual({
      kind: 'failed',
      message: 'The scores could not be checked.',
      toasted: true,
    });
    expect(server.read).not.toHaveBeenCalled();
    expect(deps.release.mutateAsync).not.toHaveBeenCalled();
  });

  it('does not release when the check cannot be saved for any other reason', async () => {
    const deps = depsWith({
      verification: {
        verifyAsync: vi.fn().mockRejectedValue(new Error('network down')),
        refreshClass: vi.fn(),
      },
    });
    const outcome = await releaseClassRow(row({ phase: 'needs-checking' }), deps);

    expect(outcome).toMatchObject({ kind: 'failed', toasted: true });
    expect(deps.release.mutateAsync).not.toHaveBeenCalled();
  });

  it.each([
    ['the release is rejected', () => ({ mutateAsync: vi.fn().mockRejectedValue(new Error('x')) })],
    [
      'no class came back released',
      () => ({ mutateAsync: vi.fn().mockResolvedValue({ released: [] }) }),
    ],
  ])(
    'says the scores are checked, not posted yet, when %s after the check was saved',
    async (_label, release) => {
      const outcome = await releaseClassRow(
        row({ phase: 'needs-checking' }),
        depsWith({ release: release() })
      );
      expect(outcome).toEqual({
        kind: 'failed',
        message: `${RETRY_POST} ${CHECKED_NOT_POSTED}`,
      });
    }
  );

  it('releases nothing and says the scores are checked when a correction is still syncing', async () => {
    server.unsynced.mockResolvedValue(true);
    const deps = depsWith({});
    const outcome = await releaseClassRow(row({ phase: 'needs-checking' }), deps);

    expect(outcome).toEqual({
      kind: 'failed',
      message: `Waiting for score changes to be sent. ${CHECKED_NOT_POSTED}`,
    });
    expect(deps.release.mutateAsync).not.toHaveBeenCalled();
  });

  it('does not queue the release when a correction landed while the server was being asked', async () => {
    // The row was clean at click time; the re-check after the read finds the write.
    server.read.mockImplementation(async () => {
      server.unsynced.mockResolvedValue(true);
      return '2026-10-10T15:45:00Z';
    });
    const deps = depsWith({});
    const outcome = await releaseClassRow(row({}), deps);

    expect(outcome).toEqual({ kind: 'failed', message: 'Waiting for score changes to be sent' });
    expect(server.unsynced).toHaveBeenCalledWith('c1');
    expect(deps.release.mutateAsync).not.toHaveBeenCalled();
  });

  it('does not release when the server says the check is gone, and refreshes the class', async () => {
    server.read.mockResolvedValue(null);
    const deps = depsWith({});
    const outcome = await releaseClassRow(row({}), deps);

    expect(outcome).toEqual({
      kind: 'failed',
      message: 'The scores changed, so this class needs checking again.',
    });
    expect(deps.verification.refreshClass).toHaveBeenCalledWith('t1');
    expect(deps.release.mutateAsync).not.toHaveBeenCalled();
  });

  it('does not release when the server cannot be asked: unknown is never "checked"', async () => {
    server.read.mockRejectedValue(new Error('down'));
    const deps = depsWith({});
    const outcome = await releaseClassRow(row({}), deps);

    expect(outcome).toEqual({ kind: 'failed', message: 'Could not check this class. Try again.' });
    expect(deps.release.mutateAsync).not.toHaveBeenCalled();
    expect(deps.verification.refreshClass).not.toHaveBeenCalled();
  });

  it('does not release when the sync re-check itself cannot be read', async () => {
    server.unsynced.mockRejectedValue(new Error('idb'));
    const deps = depsWith({});
    const outcome = await releaseClassRow(row({}), deps);

    expect(outcome).toEqual({ kind: 'failed', message: 'Could not check this class. Try again.' });
    expect(deps.release.mutateAsync).not.toHaveBeenCalled();
  });

  it('aborts when the check is taken back during the sync re-check (the LAST await)', async () => {
    let changed = false;
    server.unsynced.mockImplementation(async () => {
      changed = true;
      return false;
    });
    const deps = depsWith({ checkChanged: () => changed });
    const outcome = await releaseClassRow(row({}), deps);

    expect(outcome).toEqual({
      kind: 'failed',
      message: 'The check was just changed. Check the class and try again.',
    });
    expect(deps.release.mutateAsync).not.toHaveBeenCalled();
  });

  it('holds a class that is offline or still syncing before anything is saved or read', async () => {
    const deps = depsWith({ releaseBlockedReason: OFFLINE_RELEASE_REASON });
    expect(await releaseClassRow(row({ phase: 'needs-checking' }), deps)).toEqual({
      kind: 'skipped',
      reason: OFFLINE_RELEASE_REASON,
    });
    const syncing = depsWith({ verifyBlockedReason: 'Checking this class…' });
    expect(await releaseClassRow(row({ phase: 'needs-checking' }), syncing)).toEqual({
      kind: 'skipped',
      reason: 'Checking this class…',
    });
    expect(deps.verification.verifyAsync).not.toHaveBeenCalled();
    expect(syncing.verification.verifyAsync).not.toHaveBeenCalled();
    expect(server.read).not.toHaveBeenCalled();
  });

  it('saves nothing for a class that needs a restart, is not complete, or is not ready', async () => {
    for (const over of [
      { phase: 'needs-checking', resultsCanonical: null },
      { phase: 'needs-checking', statusCompleted: false },
      { phase: 'in-ring' },
      { phase: 'released' },
    ] as const) {
      const deps = depsWith({});
      expect(await releaseClassRow(row(over), deps)).toEqual({ kind: 'skipped', reason: null });
      expect(deps.verification.verifyAsync).not.toHaveBeenCalled();
      expect(deps.release.mutateAsync).not.toHaveBeenCalled();
    }
  });

  it('a posted class only owed its check is confirmed, not posted twice', async () => {
    const deps = depsWith({});
    const outcome = await releaseClassRow(
      row({ phase: 'needs-checking', releasedAt: '2026-10-10T16:00:00Z' }),
      deps
    );

    expect(outcome).toEqual({ kind: 'released', announce: false });
    expect(deps.verification.verifyAsync).toHaveBeenCalledTimes(1);
    expect(deps.release.mutateAsync).not.toHaveBeenCalled();
  });
});
