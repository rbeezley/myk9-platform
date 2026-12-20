import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';

import { getReportById, reportRegistry } from '@/lib/reports/reportRegistry';
import { SelectedReportHeader } from '../SelectedReportHeader';
import { REPORTS_ALSO_ON_SHOW_DESK } from '../reportCardCopy';

const props = {
  showId: 'show-1',
  financialView: 'show' as const,
  onFinancialViewChange: vi.fn(),
};

describe('SelectedReportHeader (MYK9-3251)', () => {
  it('offers the Show Desk shortcut for exactly the reports the Show Desk offers', () => {
    const linked = reportRegistry
      .filter(report => {
        const { unmount } = render(<SelectedReportHeader {...props} report={report} />);
        const has = screen.queryByRole('link', { name: 'Also on Show Desk, per class' }) !== null;
        unmount();
        return has;
      })
      .map(report => report.id);
    expect(new Set(linked)).toEqual(REPORTS_ALSO_ON_SHOW_DESK);
  });

  it('omits the shortcut when the show is not known', () => {
    render(
      <SelectedReportHeader {...props} showId={undefined} report={getReportById('scoresheet')} />
    );
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('promises the preview for a printed report, and no scope for a download-only form', () => {
    const { unmount } = render(
      <SelectedReportHeader
        {...props}
        report={getReportById('scoresheet')}
        scopeParts={['Show', 'All trials']}
      />
    );
    expect(screen.getByTestId('report-print-scope')).toHaveTextContent(
      'Will print (matches the preview): Show · All trials'
    );
    unmount();
    render(
      <SelectedReportHeader
        {...props}
        report={getReportById('ukc-nosework-change-entry-form')}
        scopeParts={['Show', 'All trials']}
      />
    );
    // The form's own config decides what its PDF holds; a line from the page picks could not match.
    expect(screen.queryByTestId('report-print-scope')).not.toBeInTheDocument();
  });
});
