import { render } from '@/test/utils/testUtils';
import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UnsentScoresBanner } from '../UnsentScoresBanner';
import { EMPTY_UNSENT_WORK, type UnsentWork } from '@/services/replication/unsentWork';

const mockUnsent = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/useUnsentWork', () => ({ useUnsentWorkState: () => mockUnsent() }));

const score = (entryId: string, showId: string | undefined, state = 'waiting') => ({
  entryId,
  showId,
  entry: undefined,
  mutation: {},
  state,
  retryIds: [],
  removeIds: [],
  hasOtherRefusedChange: false,
});

const known = (work: Partial<UnsentWork>) => ({
  status: 'known',
  work: { ...EMPTY_UNSENT_WORK, ...work },
});

describe('UnsentScoresBanner', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('says nothing while the first read has not finished', () => {
    mockUnsent.mockReturnValue({ status: 'loading', work: EMPTY_UNSENT_WORK });
    render(<UnsentScoresBanner />);
    expect(screen.queryByTestId('judge-unsent-scores')).not.toBeInTheDocument();
  });

  it('says nothing when every score has been sent', () => {
    mockUnsent.mockReturnValue(known({}));
    render(<UnsentScoresBanner />);
    expect(screen.queryByTestId('judge-unsent-scores')).not.toBeInTheDocument();
  });

  it('counts the scores and links to the Scores not sent list of their show', () => {
    mockUnsent.mockReturnValue(
      known({
        unsentScoreCount: 2,
        scores: [score('e1', 'show-7'), score('e2', 'show-7')] as never,
      })
    );
    render(<UnsentScoresBanner />);
    expect(screen.getByText('2 scores on this device have not been sent yet.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See unsent scores' })).toHaveAttribute(
      'href',
      '/at-show/show-7/scores-not-sent'
    );
  });

  it('uses the singular for one score', () => {
    mockUnsent.mockReturnValue(
      known({ unsentScoreCount: 1, scores: [score('e1', 'show-7')] as never })
    );
    render(<UnsentScoresBanner />);
    expect(screen.getByText('1 score on this device has not been sent yet.')).toBeInTheDocument();
  });

  it('links every show that has a score waiting, named when there are several', () => {
    mockUnsent.mockReturnValue(
      known({
        unsentScoreCount: 3,
        scores: [score('e1', 'show-7'), score('e2', 'show-7'), score('e3', 'show-8')] as never,
      })
    );
    render(
      <UnsentScoresBanner
        showNames={
          new Map([
            ['show-7', 'Fall Classic'],
            ['show-8', 'Harvest Nosework'],
          ])
        }
      />
    );
    expect(
      screen.getByRole('link', { name: 'See unsent scores: Fall Classic (2)' })
    ).toHaveAttribute('href', '/at-show/show-7/scores-not-sent');
    expect(
      screen.getByRole('link', { name: 'See unsent scores: Harvest Nosework (1)' })
    ).toHaveAttribute('href', '/at-show/show-8/scores-not-sent');
  });

  it('leads scores with no show to the list of an assigned show, which holds them too', () => {
    mockUnsent.mockReturnValue(
      known({ unsentScoreCount: 1, scores: [score('e1', undefined)] as never })
    );
    render(<UnsentScoresBanner fallbackShowId="show-3" />);
    expect(screen.getByRole('link', { name: 'See unsent scores' })).toHaveAttribute(
      'href',
      '/at-show/show-3/scores-not-sent'
    );
  });

  it('adds no extra link for a no-show score when a placed score already has one', () => {
    mockUnsent.mockReturnValue(
      known({
        unsentScoreCount: 2,
        scores: [score('e1', 'show-7'), score('e2', undefined)] as never,
      })
    );
    render(<UnsentScoresBanner fallbackShowId="show-3" />);
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  it('counts a no-show score in the text and has no link when the judge has no assigned show', () => {
    mockUnsent.mockReturnValue(
      known({ unsentScoreCount: 1, scores: [score('e1', undefined)] as never })
    );
    render(<UnsentScoresBanner />);
    expect(screen.getByText('1 score on this device has not been sent yet.')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
