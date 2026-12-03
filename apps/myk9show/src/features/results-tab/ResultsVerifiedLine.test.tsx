/**
 * The verified line on its own (MYK9-2693): Show Desk's finished class renders it, and PR 3 deletes
 * the Results class detail whose `ResultsClassDetail.verifiedBy` test pinned these first.
 * A check by someone other than the signed-in user names no role, because the verifier may be a
 * club admin as well as a trial secretary.
 */
import { describe, expect, it, vi } from 'vitest';
import { fromPartial } from '@total-typescript/shoehorn';
import { render, screen } from '@/test/utils/testUtils';

import type { ResultsClassRow } from './buildResultsClassRows';
import { ResultsVerifiedLine } from './ResultsVerifiedLine';

function renderLine({
  by = 'auth-me',
  online = true,
  verifying = false,
  releasing = false,
}: { by?: string; online?: boolean; verifying?: boolean; releasing?: boolean } = {}) {
  const onUndo = vi.fn();
  const view = render(
    <ResultsVerifiedLine
      row={fromPartial<ResultsClassRow>({
        id: 'class-1',
        verifiedAt: '2026-10-10T15:45:00Z',
        verifiedBy: by,
      })}
      timeZone="America/New_York"
      currentUserId="auth-me"
      verifying={verifying}
      releasing={releasing}
      online={online}
      onUndo={onUndo}
    />
  );
  return { ...view, onUndo };
}

describe('ResultsVerifiedLine', () => {
  it('says you when the signed-in user checked the scores', () => {
    renderLine();
    expect(screen.getByText(/Scores checked by you/)).toBeInTheDocument();
  });

  it('says someone else, with no role, when another user checked the scores', () => {
    renderLine({ by: 'auth-other' });
    expect(screen.getByText(/Scores checked by someone else/)).toBeInTheDocument();
    expect(screen.queryByText(/secretary/i)).not.toBeInTheDocument();
  });

  it('takes the check back from Undo check', async () => {
    const { user, onUndo } = renderLine();
    await user.click(screen.getByRole('button', { name: 'Undo check' }));
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it('holds Undo check offline and says why', () => {
    renderLine({ online: false });
    expect(screen.getByRole('button', { name: 'Undo check' })).toBeDisabled();
    expect(screen.getByText('Connect to save the check')).toBeInTheDocument();
  });

  it('holds Undo check while a post or a check is saving', () => {
    renderLine({ releasing: true });
    expect(screen.getByRole('button', { name: 'Undo check' })).toBeDisabled();
  });
});
