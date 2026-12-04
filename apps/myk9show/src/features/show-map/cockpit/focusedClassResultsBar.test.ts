import { describe, expect, it } from 'vitest';
import { fromPartial } from '@total-typescript/shoehorn';

import type { ResultsClassRow } from '@/features/results-tab/buildResultsClassRows';
import { OFFLINE_COIN_FLIP_MESSAGE } from '@/features/results-tab/CoinFlipDialog';
import { OFFLINE_RELEASE_REASON } from '@/features/results-tab/releaseClassRow';
import {
  focusedClassResultsBar,
  POST_QUESTION,
  type FocusedClassResultsGates,
} from './focusedClassResultsBar';

const GATES: FocusedClassResultsGates = {
  online: true,
  releasing: false,
  verifying: false,
  hiding: false,
  releaseBlockedReason: null,
  verifyBlockedReason: null,
  classRowSending: false,
  canPrintResults: true,
};

const row = (patch: Partial<ResultsClassRow>) =>
  fromPartial<ResultsClassRow>({
    id: 'c1',
    phase: 'ready-to-release',
    releasedAt: null,
    statusCompleted: true,
    resultsCanonical: 'canon',
    scoredCount: 4,
    expectedCount: 4,
    ...patch,
  });

describe('focusedClassResultsBar (MYK9-2693)', () => {
  it('asks the one question and posts and prints from a class ready to post', () => {
    expect(focusedClassResultsBar(row({}), GATES)).toEqual({
      question: POST_QUESTION,
      action: 'post-and-print',
      label: 'Post and print results',
      disabled: false,
      note: null,
    });
  });

  it('posts and prints from an unchecked, unposted class too: the post saves the check', () => {
    const bar = focusedClassResultsBar(row({ phase: 'needs-checking' }), GATES);
    expect(bar).toMatchObject({ action: 'post-and-print', question: POST_QUESTION });
    expect(bar.disabled).toBe(false);
  });

  it('holds the post back offline and says why', () => {
    const bar = focusedClassResultsBar(row({ phase: 'needs-checking' }), {
      ...GATES,
      online: false,
    });
    expect(bar).toMatchObject({ action: 'post-and-print', disabled: true });
    expect(bar.note).toBe(OFFLINE_RELEASE_REASON);
  });

  it('holds the post back while the release gate is closed, naming the reason', () => {
    const bar = focusedClassResultsBar(row({}), {
      ...GATES,
      releaseBlockedReason: 'Scores are still sending',
    });
    expect(bar).toMatchObject({ disabled: true, note: 'Scores are still sending' });
  });

  it('shows Posting… and stays disabled while a post is in flight', () => {
    expect(focusedClassResultsBar(row({}), { ...GATES, releasing: true })).toMatchObject({
      label: 'Posting…',
      disabled: true,
    });
  });

  it('asks to confirm, not post and print, when posted scores changed since the check', () => {
    const bar = focusedClassResultsBar(
      row({ phase: 'needs-checking', releasedAt: '2026-07-20T15:00:00Z' }),
      GATES
    );
    expect(bar).toMatchObject({ action: 'confirm', label: 'Confirm scores', question: null });
  });

  it('waits quietly while the class row is still saving a posted class', () => {
    const bar = focusedClassResultsBar(
      row({ phase: 'needs-checking', releasedAt: '2026-07-20T15:00:00Z' }),
      { ...GATES, classRowSending: true }
    );
    expect(bar.action).toBeNull();
    expect(bar.note).toMatch(/updates when the save finishes/);
  });

  it('offers no button until the class is marked complete', () => {
    const bar = focusedClassResultsBar(
      row({ phase: 'needs-checking', statusCompleted: false }),
      GATES
    );
    expect(bar.action).toBeNull();
  });

  it('records the coin flip first when there is a tie', () => {
    expect(focusedClassResultsBar(row({ phase: 'needs-coin-flip' }), GATES)).toMatchObject({
      action: 'coin-flip',
      label: 'Record coin flip',
      disabled: false,
    });
  });

  it.each(['released', 'needs-initials', 'done'] as const)(
    'only prints a posted class (%s): reprinting posts nothing',
    phase => {
      expect(
        focusedClassResultsBar(row({ phase, releasedAt: '2026-07-20T15:00:00Z' }), GATES)
      ).toMatchObject({ action: 'print', label: 'Print results', question: null });
    }
  );

  it('reprints a posted class waiting on its judge, naming no registry wording', () => {
    const bar = focusedClassResultsBar(
      row({ phase: 'needs-initials', releasedAt: '2026-07-20T15:00:00Z' }),
      GATES
    );
    expect(bar).toMatchObject({
      action: 'print',
      note: 'Posted.',
    });
  });

  it('claims nothing about what exhibitors see, sending or not: the replica cannot tell', () => {
    for (const classRowSending of [false, true]) {
      const bar = focusedClassResultsBar(
        row({ phase: 'released', releasedAt: '2026-07-20T15:00:00Z' }),
        {
          ...GATES,
          classRowSending,
        }
      );
      expect(bar).toMatchObject({ action: 'print', note: 'Posted.' });
    }
  });

  it('offers no print button when the results sheet cannot be opened', () => {
    const bar = focusedClassResultsBar(row({ phase: 'released' }), {
      ...GATES,
      canPrintResults: false,
    });
    expect(bar.action).toBeNull();
  });

  it.each(['release-unknown', 'not-started', 'in-ring', 'cancelled', 'no-dogs'] as const)(
    'offers no button for %s',
    phase => {
      const bar = focusedClassResultsBar(row({ phase, scoredCount: 2 }), GATES);
      expect(bar.action).toBeNull();
      expect(bar.note).toBeTruthy();
    }
  );

  it.each(['needs-initials', 'done'] as const)(
    'offers nothing to print for a class where every dog was absent (%s, never posted)',
    phase => {
      const bar = focusedClassResultsBar(
        row({ phase, releasedAt: null, expectedCount: 0, scoredCount: 0 }),
        GATES
      );
      expect(bar.action).toBeNull();
      expect(bar.note).toMatch(/No dogs ran/);
    }
  );

  it('says Post results, not print, when the results sheet cannot open after the post', () => {
    const bar = focusedClassResultsBar(row({}), { ...GATES, canPrintResults: false });
    expect(bar).toMatchObject({ action: 'post-and-print', label: 'Post results' });
    expect(bar.note).toMatch(/not ready to print/);
  });
});

/**
 * The gates the Results tab's detail used to carry (MYK9-1175, MYK9-2694, MYK9-1264): the words a
 * held-back button says, and which hold wins when two apply.
 */
describe('focusedClassResultsBar gates', () => {
  const POSTED = '2026-07-20T15:00:00Z';

  it('says to restart the app when the scores on this device have no canonical form', () => {
    const bar = focusedClassResultsBar(
      row({ phase: 'needs-checking', resultsCanonical: null }),
      GATES
    );
    expect(bar).toMatchObject({ action: 'post-and-print', disabled: true });
    expect(bar.note).toBe('Restart the app before these scores can be posted');
  });

  it('keeps the button disabled with quiet copy until the first class sync read, then enables it', () => {
    const waiting = focusedClassResultsBar(row({ phase: 'needs-checking' }), {
      ...GATES,
      verifyBlockedReason: 'Checking this class…',
    });
    expect(waiting).toMatchObject({ disabled: true, note: 'Checking this class…' });

    const settled = focusedClassResultsBar(row({ phase: 'needs-checking' }), GATES);
    expect(settled).toMatchObject({ disabled: false, note: null });
  });

  it('names a queued class change that must send first', () => {
    const reason = "Waiting for this class's changes to be sent before the check can show";
    expect(
      focusedClassResultsBar(row({ phase: 'needs-checking' }), {
        ...GATES,
        verifyBlockedReason: reason,
      })
    ).toMatchObject({ disabled: true, note: reason });
  });

  it('on a class that is only owed its check, the check hold comes before the release hold', () => {
    const bar = focusedClassResultsBar(row({ phase: 'needs-checking' }), {
      ...GATES,
      verifyBlockedReason: 'Checking this class…',
      releaseBlockedReason: 'Waiting for score changes to be sent',
    });
    expect(bar.note).toBe('Checking this class…');
  });

  it('offline beats the saving state on a posted class: the offline reason, not a wait that cannot finish', () => {
    const bar = focusedClassResultsBar(row({ phase: 'needs-checking', releasedAt: POSTED }), {
      ...GATES,
      online: false,
      classRowSending: true,
    });
    expect(bar).toMatchObject({ action: 'confirm', disabled: true });
    expect(bar.note).toBe(OFFLINE_RELEASE_REASON);
  });

  it('online, a posted class whose own row is sending shows the quiet saving note and no Confirm', () => {
    const bar = focusedClassResultsBar(row({ phase: 'needs-checking', releasedAt: POSTED }), {
      ...GATES,
      classRowSending: true,
    });
    expect(bar).toMatchObject({
      action: null,
      note: 'The results are posted. This updates when the save finishes.',
    });
  });

  it('still warns, and enables Confirm, when a posted class changed after its check and nothing is pending', () => {
    const bar = focusedClassResultsBar(row({ phase: 'needs-checking', releasedAt: POSTED }), GATES);
    expect(bar).toMatchObject({ action: 'confirm', disabled: false });
    expect(bar.note).toMatch(/scores changed since they were checked/);
  });

  it('shows Saving… while the check is being saved, on a class posting or confirming', () => {
    expect(
      focusedClassResultsBar(row({ phase: 'needs-checking' }), { ...GATES, verifying: true })
    ).toMatchObject({ label: 'Saving…', disabled: true });
    expect(
      focusedClassResultsBar(row({ phase: 'needs-checking', releasedAt: POSTED }), {
        ...GATES,
        verifying: true,
      })
    ).toMatchObject({ label: 'Saving…', disabled: true });
  });

  it('disables every button while a hide is in flight', () => {
    for (const patch of [
      { phase: 'ready-to-release' },
      { phase: 'needs-checking' },
      { phase: 'needs-checking', releasedAt: POSTED },
      { phase: 'needs-coin-flip' },
    ] as const) {
      expect(focusedClassResultsBar(row(patch), { ...GATES, hiding: true }).disabled).toBe(true);
    }
  });

  it('holds the coin flip offline with the offline coin-flip words', () => {
    const bar = focusedClassResultsBar(row({ phase: 'needs-coin-flip' }), {
      ...GATES,
      online: false,
    });
    expect(bar).toMatchObject({ action: 'coin-flip', disabled: true });
    expect(bar.note).toBe(OFFLINE_COIN_FLIP_MESSAGE);
  });

  it('says to mark the class complete before its scores can be checked', () => {
    const bar = focusedClassResultsBar(
      row({ phase: 'needs-checking', statusCompleted: false }),
      GATES
    );
    expect(bar.note).toBe('Mark the class complete before its scores can be checked and posted.');
  });

  it('offers no post when the posting state is unknown, and says it is held back', () => {
    const bar = focusedClassResultsBar(row({ phase: 'release-unknown' }), GATES);
    expect(bar.action).toBeNull();
    expect(bar.note).toBe(
      'Could not read whether this class is posted. Post is held back until it is known.'
    );
  });
});
