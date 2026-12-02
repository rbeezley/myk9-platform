import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { ClassScoresNotSentLine } from './ClassScoresNotSentLine';
import { useQueuedScoresByClass } from './useQueuedScoresByClass';

vi.mock('./useQueuedScoresByClass', () => ({ useQueuedScoresByClass: vi.fn() }));

describe('ClassScoresNotSentLine (MYK9-2696)', () => {
  beforeEach(() => {
    vi.mocked(useQueuedScoresByClass).mockReturnValue(new Map([['class-1', 2]]));
  });

  it('says how many scores this class holds on the phone, linked to the list', () => {
    render(<ClassScoresNotSentLine showId="show-1" classIds={['class-1']} />);

    expect(screen.getByRole('status')).toHaveTextContent(
      '2 scores not sent yet, held on this phone and sent when you are back online'
    );
    expect(screen.getByRole('link')).toHaveAttribute('href', '/at-show/show-1/scores-not-sent');
  });

  it('counts only this class, and both halves of a combined list', () => {
    vi.mocked(useQueuedScoresByClass).mockReturnValue(
      new Map([
        ['class-1', 1],
        ['class-2', 2],
        ['other', 5],
      ])
    );
    render(<ClassScoresNotSentLine showId="show-1" classIds={['class-1', 'class-2']} />);

    expect(screen.getByRole('status')).toHaveTextContent(/^3 scores not sent yet/);
  });

  it('renders nothing once the class is sent', () => {
    vi.mocked(useQueuedScoresByClass).mockReturnValue(new Map());
    render(<ClassScoresNotSentLine showId="show-1" classIds={['class-1']} />);

    expect(screen.queryByRole('status')).toBeNull();
  });
});
