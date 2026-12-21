/**
 * MYK9-3317: leaving a report on a phone returns focus to the row she opened, or to the search
 * field when that row is gone. Plain fireEvent: user-event on the whole page is very slow in jsdom.
 */
import { useRef, useState, type ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@/test/utils/testUtils';
import { focusReportListItem } from '../focusReportListItem';
import { useReportPane } from '../useReportPane';

function List({ rows }: { rows: ReactNode }) {
  return (
    <div data-testid="list">
      <input id="reports-search" aria-label="Search" />
      {rows}
    </div>
  );
}
const row = (id: string, disabled = false) => (
  <ul>
    <li data-report-id={id}>
      <button data-report-open disabled={disabled}>
        {id}
      </button>
    </li>
  </ul>
);
const root = () => screen.getByTestId('list');

describe('focusReportListItem', () => {
  it('focuses the row of the report that was open', () => {
    render(<List rows={row('ribbon-counts')} />);
    focusReportListItem(root(), 'ribbon-counts');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'ribbon-counts' }));
  });

  it('falls back to the search field when the row is no longer listed', () => {
    render(<List rows={row('scoresheet')} />);
    focusReportListItem(root(), 'ribbon-counts');
    expect(document.activeElement).toBe(screen.getByLabelText('Search'));
  });

  it('falls back to the search field when the row sits in a hidden group', () => {
    render(<List rows={<div className="hidden">{row('ribbon-counts')}</div>} />);
    focusReportListItem(root(), 'ribbon-counts');
    expect(document.activeElement).toBe(screen.getByLabelText('Search'));
  });

  it('falls back to the search field when the row cannot be pressed', () => {
    render(<List rows={row('ribbon-counts', true)} />);
    focusReportListItem(root(), 'ribbon-counts');
    expect(document.activeElement).toBe(screen.getByLabelText('Search'));
  });
});

function Harness({ reportId }: { reportId: string }) {
  const listRef = useRef<HTMLDivElement>(null);
  const paneRef = useRef<HTMLElement>(null);
  const pane = useReportPane(false, paneRef, { ref: listRef, reportId });
  const [search, setSearch] = useState('');
  return (
    <div>
      <div ref={listRef} className={pane.showing === 'report' ? 'hidden' : ''}>
        <input
          id="reports-search"
          aria-label="Search"
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
        {search.includes('rib') && (
          <ul>
            <li data-report-id="ribbon-counts">
              <button data-report-open onClick={pane.openReport}>
                Ribbon Counts
              </button>
            </li>
          </ul>
        )}
      </div>
      <section ref={paneRef} className={pane.showing === 'list' ? 'hidden' : ''}>
        <button onClick={pane.backToList}>Change report</button>
      </section>
    </div>
  );
}

describe('useReportPane focus return', () => {
  it('returns focus to the row she opened and keeps the search', () => {
    render(<Harness reportId="ribbon-counts" />);
    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'ribbon' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ribbon Counts' }));
    fireEvent.click(screen.getByRole('button', { name: 'Change report' }));

    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Ribbon Counts' }));
    expect(screen.getByLabelText('Search')).toHaveValue('ribbon');
  });

  it('goes to the search field when the search no longer lists that report', () => {
    render(<Harness reportId="scoresheet" />);
    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'ribbon' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ribbon Counts' }));
    fireEvent.click(screen.getByRole('button', { name: 'Change report' }));

    expect(document.activeElement).toBe(screen.getByLabelText('Search'));
  });

  it('does not take focus on first render', () => {
    render(<Harness reportId="ribbon-counts" />);
    expect(document.activeElement).toBe(document.body);
  });
});
