import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import { HandlerQuestionJump } from './HandlerQuestionJump';
import {
  HANDLER_CLASHES_ID,
  UNANSWERED_ATTR,
} from '@/components/shows/RegistrationWorkflow/HandlerClashSection';

describe('HandlerQuestionJump (MYK9-3176)', () => {
  it('renders only while the handler question is what blocks Next', () => {
    const { rerender } = render(<HandlerQuestionJump blocking />);
    expect(screen.getByRole('button', { name: 'Go to the question' })).toBeInTheDocument();
    rerender(<HandlerQuestionJump blocking={false} />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('focuses the first UNANSWERED question, not an answered one above it', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    render(
      <>
        <div id={HANDLER_CLASHES_ID}>
          <div>
            <input aria-label="First (answered)" />
          </div>
          <div {...{ [UNANSWERED_ATTR]: 'true' }}>
            <input aria-label="Second (waiting)" />
          </div>
        </div>
        <HandlerQuestionJump blocking />
      </>
    );
    await userEvent.click(screen.getByRole('button', { name: 'Go to the question' }));
    expect(screen.getByLabelText('Second (waiting)')).toHaveFocus();
  });
});
