import { describe, expect, it } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { PastShowNotDownloadedNotice } from './PastShowNotDownloadedNotice';

describe('PastShowNotDownloadedNotice', () => {
  it('says the finished show is not saved on this device when offline and never loaded', () => {
    render(<PastShowNotDownloadedNotice state="not-downloaded" />);
    expect(screen.getByRole('status').textContent).toContain('not saved on this device');
  });

  it('says it will retry after a failed load', () => {
    render(<PastShowNotDownloadedNotice state="failed" />);
    expect(screen.getByRole('status').textContent).toContain('will try again');
  });

  it.each(['loading', 'ready', 'loaded'] as const)('shows nothing while %s', state => {
    render(<PastShowNotDownloadedNotice state={state} />);
    expect(screen.queryByRole('status')).toBeNull();
  });
});
