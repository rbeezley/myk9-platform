import { describe, expect, it, vi } from 'vitest';
import { render, screen, userEvent } from '@/test/utils/testUtils';
import { ScheduleList } from '../ScheduleList';
import { scheduleFixture } from './scheduleFixture';

const exportRowsCsv = vi.hoisted(() => vi.fn());
vi.mock('@/utils/downloadCsv', async importOriginal => ({
  ...(await importOriginal<typeof import('@/utils/downloadCsv')>()),
  exportRowsCsv,
}));
// The export button the header's Actions menu would press.
const pageExport = vi.hoisted(() => ({ run: () => {} }));
vi.mock('@/features/actions/pageEditTarget', () => ({
  usePageExportAction: ({ run }: { run: () => void }) => {
    pageExport.run = run;
  },
}));

function renderList(classes = scheduleFixture()) {
  return render(
    <ScheduleList
      showId="show-1"
      classes={classes}
      hasUserEntries
      dogNamesByClassId={new Map([['d0t0-Container-Novice', ['Willow']]])}
    />,
    { initialRoute: '/shows/show-1?tab=schedule' }
  );
}

const rowIds = () =>
  Array.from(document.querySelectorAll('[data-class-id]'), a => a.getAttribute('data-class-id'));

describe('ScheduleList (MYK9-3463)', () => {
  it('opens on the first day and trial and links each class to its page', () => {
    renderList();
    expect(rowIds()).toEqual([
      'd0t0-Container-Novice',
      'd0t0-Container-Master',
      'd0t0-Interior-Novice',
      'd0t0-Interior-Master',
    ]);
    expect(screen.getByRole('link', { name: /Willow/ })).toHaveAttribute(
      'href',
      expect.stringContaining('d0t0-Container-Novice')
    );
  });

  it('shows the other day and trial when chosen', async () => {
    const user = userEvent.setup();
    renderList();
    await user.click(screen.getByRole('button', { name: /Sun, Dec 27/ }));
    await user.click(screen.getByRole('button', { name: 'Trial 2' }));
    expect(rowIds()?.[0]).toBe('d1t1-Container-Novice');
  });

  it('searches the days and trials that are not chosen', async () => {
    const user = userEvent.setup();
    renderList();
    await user.type(screen.getByRole('textbox'), 'interior master');
    expect(screen.getByRole('status')).toHaveTextContent('4 classes across the show');
    expect(rowIds()).toContain('d1t1-Interior-Master');
  });

  it('narrows to the classes the viewer is in', async () => {
    const user = userEvent.setup();
    renderList();
    await user.click(screen.getByRole('switch', { name: 'Mine only' }));
    expect(rowIds()).toEqual(['d0t0-Container-Novice']);
  });

  it('exports the whole show with posted rings', () => {
    renderList();
    pageExport.run();
    const [name, headers, rows] = exportRowsCsv.mock.calls[0]!;
    expect(name).toBe('classes');
    expect(rows).toHaveLength(16);
    expect(rows[0][headers.indexOf('Ring')]).toBeDefined();
  });

  it('says so when no classes are set up', () => {
    renderList([]);
    expect(screen.getByText("Classes for this show haven't been set up yet.")).toBeInTheDocument();
  });
});
