import { describe, expect, it } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { AskQGuideLinks } from './AskQGuideLinks';
import { usePublishPageManagerView } from '@/features/admin-help/pageManagerView';

describe('AskQGuideLinks (MYK9-3561)', () => {
  it('links the current page to its guide section, beside all the guides', () => {
    render(<AskQGuideLinks />, { initialRoute: '/shows/abc/entries' });

    expect(screen.getByRole('link', { name: 'Help for this page' })).toHaveAttribute(
      'href',
      'https://help.myk9show.com/guides/secretary-guide#4--approve-or-accept-online-entries'
    );
    expect(screen.getByRole('link', { name: 'Help & Guides' })).toHaveAttribute('target', '_blank');
  });

  it('follows the manager view the page reports, not the role alone', () => {
    function ManagerPage() {
      usePublishPageManagerView(true);
      return null;
    }
    render(
      <>
        <ManagerPage />
        <AskQGuideLinks />
      </>,
      { initialRoute: '/shows/abc' }
    );

    expect(screen.getByRole('link', { name: 'Help for this page' })).toHaveAttribute(
      'href',
      'https://help.myk9show.com/guides/secretary-guide#check-the-show-is-ready'
    );
  });

  it('gives the exhibitor section on the same show page when no manager view is reported', () => {
    render(<AskQGuideLinks />, { initialRoute: '/shows/abc' });

    expect(screen.getByRole('link', { name: 'Help for this page' })).toHaveAttribute(
      'href',
      'https://help.myk9show.com/guides/exhibitor-guide#section-1--find-a-show'
    );
  });

  it('offers only all the guides on a page without its own section', () => {
    render(<AskQGuideLinks />, { initialRoute: '/admin/users' });

    expect(screen.queryByRole('link', { name: 'Help for this page' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Help & Guides' })).toBeInTheDocument();
  });
});
