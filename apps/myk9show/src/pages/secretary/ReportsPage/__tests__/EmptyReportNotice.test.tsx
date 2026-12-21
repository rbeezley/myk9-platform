import { describe, expect, it } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { EmptyReportNotice } from '../EmptyReportNotice';

describe('EmptyReportNotice (MYK9-3317)', () => {
  it('says nobody has entered when the selection holds no entry', () => {
    render(<EmptyReportNotice reason="no-entries" />);
    expect(screen.getByRole('status')).toHaveTextContent('It fills in once dogs are entered.');
  });

  it('does not promise future entries when every dog is withdrawn or pulled', () => {
    render(<EmptyReportNotice reason="all-set-aside" />);
    const notice = screen.getByRole('status');
    expect(notice).toHaveTextContent(
      'None of the dogs in this selection go on this report (for example withdrawn, moved or held), so there is nothing to print.'
    );
    expect(notice).not.toHaveTextContent('fills in once dogs are entered');
  });
});
