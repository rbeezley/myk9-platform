import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@/test/utils/testUtils';
import { IncidentNotice } from '../IncidentNotice';
import { useIncident } from '../useIncident';

vi.mock('../useIncident', () => ({ useIncident: vi.fn() }));
const mockIncident = vi.mocked(useIncident);
const incident = { message: 'Entry lists are slow.', postedAt: '2027-03-06T14:14:00Z' };
const heightVar = () => document.documentElement.style.getPropertyValue('--incident-notice-height');

describe('IncidentNotice', () => {
  beforeEach(() => {
    mockIncident.mockReturnValue(incident);
  });
  afterEach(() => {
    document.documentElement.style.removeProperty('--incident-notice-height');
  });

  it('renders nothing when no incident is posted', () => {
    mockIncident.mockReturnValue(null);
    render(<IncidentNotice />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('names the problem and what still works, and links the status page', () => {
    render(<IncidentNotice />);
    const notice = screen.getByRole('alert');
    expect(notice).toHaveTextContent('Entry lists are slow.');
    expect(notice).toHaveTextContent('Offline scoring keeps saving on your device.');
    expect(notice).toHaveTextContent('printed trial packet');
    expect(screen.getByRole('link', { name: 'Status page' })).toHaveAttribute(
      'href',
      'https://rbeezley.github.io/myk9-platform/'
    );
  });

  it('can be made smaller but not dismissed', () => {
    render(<IncidentNotice />);
    fireEvent.click(screen.getByRole('button', { name: 'Hide' }));
    expect(screen.getByRole('alert')).toHaveTextContent('We know about a problem');
    expect(screen.queryByText('Entry lists are slow.')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show' }));
    expect(screen.getByText('Entry lists are slow.')).toBeInTheDocument();
  });

  it('moves the fixed chrome down, and takes that back when it goes', () => {
    const view = render(<IncidentNotice />, { initialRoute: '/shows' });
    expect(heightVar()).toBe('0px');
    view.unmount();
    expect(heightVar()).toBe('');
  });

  it('stays under dialogs and sheets', () => {
    render(<IncidentNotice />, { initialRoute: '/shows' });
    expect(screen.getByRole('alert')).toHaveClass('z-40');
  });

  it('sits in the page on ringside, where there is no app header', () => {
    render(<IncidentNotice />, { initialRoute: '/at-show' });
    expect(screen.getByRole('alert').className).not.toContain('fixed');
    expect(heightVar()).toBe('');
  });
});
