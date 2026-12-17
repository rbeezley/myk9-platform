import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import { HandlerQuestionJump } from './HandlerQuestionJump';
import { HANDLER_CLASHES_ID } from '@/components/shows/RegistrationWorkflow/HandlerClashSection';

describe('HandlerQuestionJump (MYK9-3176)', () => {
  it('renders only on Classes while a handler question is unanswered and Next is blocked', () => {
    const { rerender } = render(
      <HandlerQuestionJump blocked stepId="class-selection" pending={1} />
    );
    expect(screen.getByRole('button', { name: 'Go to the question' })).toBeInTheDocument();
    rerender(<HandlerQuestionJump blocked stepId="payment" pending={1} />);
    expect(screen.queryByRole('button')).toBeNull();
    rerender(<HandlerQuestionJump blocked stepId="class-selection" pending={0} />);
    expect(screen.queryByRole('button')).toBeNull();
    rerender(<HandlerQuestionJump blocked={false} stepId="class-selection" pending={1} />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('scrolls the question into view and focuses its box', async () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    render(
      <>
        <div id={HANDLER_CLASHES_ID}>
          <input aria-label="Handler" />
        </div>
        <HandlerQuestionJump blocked stepId="class-selection" pending={1} />
      </>
    );
    await userEvent.click(screen.getByRole('button', { name: 'Go to the question' }));
    expect(scrollIntoView).toHaveBeenCalled();
    expect(screen.getByLabelText('Handler')).toHaveFocus();
  });
});
