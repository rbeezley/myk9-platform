import { describe, expect, it } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { PracticeShowBadge, PracticeShowNotice } from './PracticeShow';
import { PRACTICE_SHOW_EXPLANATION } from './practiceShowCopy';

describe('practice show wording (MYK9-3675)', () => {
  it('names a practice show and says why search does not list it', () => {
    render(<PracticeShowNotice show={{ isPractice: true }} />);
    expect(screen.getByRole('note', { name: 'Practice show' })).toHaveTextContent(
      PRACTICE_SHOW_EXPLANATION
    );
  });

  it('says nothing about a real show', () => {
    render(
      <>
        <PracticeShowNotice show={{ isPractice: false }} />
        <PracticeShowBadge show={{}} />
      </>
    );
    expect(screen.queryByText(/practice show/i)).not.toBeInTheDocument();
  });
});
