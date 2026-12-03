import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { ClassScoresNotSentLine } from './ClassScoresNotSentLine';
import { useClassScoreQueue } from './useQueuedScoresByClass';

vi.mock('./useQueuedScoresByClass', () => ({ useClassScoreQueue: vi.fn() }));

describe('ClassScoresNotSentLine (MYK9-2696)', () => {
  beforeEach(() => {
    vi.mocked(useClassScoreQueue).mockReturnValue({
      queued: new Map([['class-1', 2]]),
      refused: new Map(),
    });
  });

  it('says how many scores this class holds on the phone, linked to the list', () => {
    render(<ClassScoresNotSentLine showId="show-1" classIds={['class-1']} />);

    expect(screen.getByRole('status')).toHaveTextContent(
      '2 scores not sent yet, held on this phone and sent when you are back online'
    );
    expect(screen.getByRole('link')).toHaveAttribute('href', '/at-show/show-1/scores-not-sent');
  });

  it('counts only this class, and both halves of a combined list', () => {
    vi.mocked(useClassScoreQueue).mockReturnValue({
      queued: new Map([
        ['class-1', 1],
        ['class-2', 2],
        ['other', 5],
      ]),
      refused: new Map(),
    });
    render(<ClassScoresNotSentLine showId="show-1" classIds={['class-1', 'class-2']} />);

    expect(screen.getByRole('status')).toHaveTextContent(/^3 scores not sent yet/);
  });

  it('does not promise automatic delivery when a score was refused', () => {
    vi.mocked(useClassScoreQueue).mockReturnValue({
      queued: new Map([['class-1', 2]]),
      refused: new Map([['class-1', 1]]),
    });
    render(<ClassScoresNotSentLine showId="show-1" classIds={['class-1']} />);

    const line = screen.getByRole('status');
    expect(line).toHaveTextContent('2 scores not sent yet, held on this phone. Tap to review');
    expect(line).not.toHaveTextContent('back online');
  });

  it('renders nothing once the class is sent', () => {
    vi.mocked(useClassScoreQueue).mockReturnValue({ queued: new Map(), refused: new Map() });
    render(<ClassScoresNotSentLine showId="show-1" classIds={['class-1']} />);

    expect(screen.queryByRole('status')).toBeNull();
  });
});
