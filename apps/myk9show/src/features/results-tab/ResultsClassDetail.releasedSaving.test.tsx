/**
 * MYK9-2694: right after Release, this device has not yet learned the check the release saved
 * (the class row is still sending). A released class must not claim the scores changed then.
 */
import { describe, expect, it, vi } from 'vitest';
import { Route, Routes } from 'react-router-dom';
import { render, screen } from '@/test/utils/testUtils';
import type { ResultsClassRow } from './buildResultsClassRows';
import { ResultsClassDetail } from './ResultsClassDetail';

const releasedUnchecked = {
  id: 'class-1',
  trialId: 'trial-1',
  name: 'Containers Open',
  trialLabel: 'Trial 1',
  judgeName: 'Pat Judge',
  finishedAt: null,
  registryId: 'akc-scent-work',
  statusCompleted: true,
  resultsCanonical: 'canonical',
  phase: 'needs-checking',
  phaseLabel: 'Needs checking',
  scoredCount: 1,
  expectedCount: 1,
  qualifiedCount: 1,
  releasedAt: '2026-12-01T02:47:48.588Z',
  verifiedAt: null,
  verifiedBy: null,
  judgeSignedOffAt: null,
  paperwork: [],
  entries: [],
} as unknown as ResultsClassRow;

function renderDetail(classRowSending: boolean, verifyBlockedReason: string | null, online = true) {
  render(
    <Routes>
      <Route
        path="*"
        element={
          <ResultsClassDetail
            showId="show-1"
            row={releasedUnchecked}
            timeZone="America/New_York"
            releasing={false}
            onRelease={vi.fn()}
            onHide={vi.fn()}
            hiding={false}
            onRetry={vi.fn()}
            onUndoVerify={vi.fn()}
            verifying={false}
            online={online}
            onRecordCoinFlip={vi.fn()}
            releaseBlockedReason={null}
            verifyBlockedReason={verifyBlockedReason}
            classRowSending={classRowSending}
            currentUserId="auth-me"
          />
        }
      />
    </Routes>
  );
}

describe('ResultsClassDetail released class while its own row is sending', () => {
  it('shows a quiet saving state, no stale-check warning and no Confirm button', () => {
    renderDetail(true, "Waiting for this class's changes to be sent before the check can show");
    expect(screen.getByRole('heading', { name: 'Saving the release' })).toBeInTheDocument();
    expect(screen.queryByText(/scores were changed/i)).toBeNull();
    expect(screen.queryByText('Confirm the scores')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Confirm scores' })).toBeNull();
  });

  it('offline, keeps the offline hint instead of a saving state that cannot finish', () => {
    renderDetail(
      true,
      "Waiting for this class's changes to be sent before the check can show",
      false
    );
    expect(screen.queryByRole('heading', { name: 'Saving the release' })).toBeNull();
    expect(screen.getByText('Connect to release from here')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm scores' })).toBeDisabled();
  });

  it('still warns when the scores really changed after a check and nothing is pending', () => {
    renderDetail(false, null);
    expect(screen.getByText('Confirm the scores')).toBeInTheDocument();
    expect(screen.getByText(/scores were changed since they were last checked/i)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Confirm scores' })).toBeEnabled();
  });
});
