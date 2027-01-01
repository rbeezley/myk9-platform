/**
 * MYK9-3904: a cloned show keeps its source judges and class assignments. Review counted them
 * as assigned and said nothing about the ones step 3 refuses for lacking credentials.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@/test/utils/testUtils';
import type { User } from '@/types/user-types';

const h = vi.hoisted(() => ({
  people: [] as unknown[],
  isLoading: false,
  error: null as string | null,
  directoryIncomplete: false,
}));

vi.mock('@/store/userStore', () => ({
  useUserStore: (selector: (s: unknown) => unknown) =>
    selector({
      people: h.people,
      isLoading: h.isLoading,
      error: h.error,
      directoryIncomplete: h.directoryIncomplete,
      loadPeople: vi.fn(),
    }),
}));

import { ReviewJudgeEligibilityNotice } from '../ReviewJudgeEligibilityNotice';
import { reviewJudgeEligibility } from '../reviewJudgeEligibility';

const person = (id: string, organization: string, status = 'Active') =>
  ({
    id,
    firstName: id === 'ok' ? 'Olive' : 'Lee',
    lastName: id === 'ok' ? 'Kay' : 'Apsed',
    judgeInfo: { judgeNumber: '1', qualifications: [{ organization, status }] },
  }) as unknown as User;

const trials = [{ classes: [{ judgeId: 'ok' }, { judgeId: 'lapsed' }, { judgeId: 'lapsed' }] }];
const judgeDetails = { ok: { name: 'Olive Kay' }, lapsed: { name: 'Lee Apsed' } };
const base = {
  judgeIds: ['ok', 'lapsed'],
  trials,
  organization: 'AKC',
  loading: false,
  failed: false,
};

describe('reviewJudgeEligibility', () => {
  it('flags an expired or other-registry judge and counts their classes', () => {
    for (const lapsed of [person('lapsed', 'AKC', 'Expired'), person('lapsed', 'UKC')]) {
      expect(reviewJudgeEligibility({ ...base, people: [person('ok', 'AKC'), lapsed] })).toEqual({
        registry: 'AKC',
        unqualifiedIds: ['lapsed'],
        uncheckedIds: [],
        classCount: 2,
      });
    }
  });

  // A cloned class can name a judge the show's judge list does not.
  it('checks a judge named only on a class', () => {
    const people = [person('ok', 'AKC'), person('lapsed', 'UKC')];
    expect(reviewJudgeEligibility({ ...base, judgeIds: ['ok'], people })).toMatchObject({
      unqualifiedIds: ['lapsed'],
      classCount: 2,
    });
  });

  it('says nothing when every judge is qualified, while loading, or with no registry', () => {
    const qualified = [person('ok', 'AKC'), person('lapsed', 'AKC')];
    expect(reviewJudgeEligibility({ ...base, people: qualified })).toBeNull();
    expect(reviewJudgeEligibility({ ...base, people: [] })).toBeNull();
    const unqualified = [person('ok', 'UKC')];
    expect(reviewJudgeEligibility({ ...base, people: unqualified, loading: true })).toBeNull();
    expect(
      reviewJudgeEligibility({ ...base, people: unqualified, organization: 'Other' })
    ).toBeNull();
  });

  it('calls an unreadable judge unchecked, never missing credentials', () => {
    expect(reviewJudgeEligibility({ ...base, people: [], failed: true })).toMatchObject({
      unqualifiedIds: [],
      uncheckedIds: ['ok', 'lapsed'],
    });
    expect(reviewJudgeEligibility({ ...base, people: [person('ok', 'AKC')] })).toMatchObject({
      unqualifiedIds: [],
      uncheckedIds: ['lapsed'],
    });
  });
});

describe('ReviewJudgeEligibilityNotice', () => {
  const onReviewJudges = vi.fn();
  const renderNotice = ({ reachable = true } = {}) =>
    render(
      <ReviewJudgeEligibilityNotice
        judgeIds={base.judgeIds}
        trials={trials}
        judgeDetails={judgeDetails}
        organization="AKC"
        onReviewJudges={reachable ? onReviewJudges : undefined}
      />
    );

  beforeEach(() => {
    onReviewJudges.mockReset();
    h.people = [person('ok', 'AKC'), person('lapsed', 'AKC', 'Expired')];
    h.isLoading = false;
    h.error = null;
    h.directoryIncomplete = false;
  });

  it('names the judge and their classes and links to Officials', () => {
    renderNotice();

    const card = screen.getByTestId('review-judge-credentials-warning');
    expect(card).toHaveTextContent('1 judge without active AKC credentials');
    expect(card).toHaveTextContent('Lee Apsed. 2 classes assigned to them still count');
    expect(card).not.toHaveTextContent('Olive Kay');
    fireEvent.click(screen.getByRole('button', { name: 'Review judges' }));
    expect(onReviewJudges).toHaveBeenCalledTimes(1);
  });

  it('treats a saved list that failed to refresh as unchecked, not as an answer', () => {
    h.directoryIncomplete = true;
    renderNotice();

    expect(screen.queryByTestId('review-judge-credentials-warning')).toBeNull();
    expect(screen.getByTestId('review-judge-credentials-unchecked')).toHaveTextContent(
      'Olive Kay, Lee Apsed'
    );
  });

  it('names a judge from the loaded person when the cloned name is a placeholder', () => {
    render(
      <ReviewJudgeEligibilityNotice
        judgeIds={base.judgeIds}
        trials={trials}
        judgeDetails={{ lapsed: { name: 'Unknown Judge' } }}
        organization="AKC"
      />
    );

    expect(screen.getByTestId('review-judge-credentials-warning')).toHaveTextContent('Lee Apsed.');
  });

  it('offers no button where Officials cannot be reached', () => {
    renderNotice({ reachable: false });

    expect(screen.getByTestId('review-judge-credentials-warning')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Review judges' })).toBeNull();
  });
});
