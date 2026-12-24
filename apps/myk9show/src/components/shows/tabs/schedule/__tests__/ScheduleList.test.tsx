import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, userEvent } from '@/test/utils/testUtils';
import { ScheduleList } from '../ScheduleList';
import { scheduleFixture } from './scheduleFixture';

const exportRowsCsv = vi.hoisted(() => vi.fn());
vi.mock('@/utils/downloadCsv', async importOriginal => ({
  ...(await importOriginal<typeof import('@/utils/downloadCsv')>()),
  exportRowsCsv,
}));
// The export button the header's Actions menu would press.
const pageExport = vi.hoisted(() => ({ run: () => {}, enabled: false }));
vi.mock('@/features/actions/pageEditTarget', () => ({
  usePageExportAction: ({ run, enabled }: { run: () => void; enabled: boolean }) => {
    pageExport.run = run;
    pageExport.enabled = enabled;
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

/** The rows of the last export, keyed by column. */
function exportedRows() {
  const [, headers, rows] = exportRowsCsv.mock.calls.at(-1)!;
  return (rows as unknown[][]).map(row =>
    Object.fromEntries((headers as string[]).map((header, i) => [header, row[i]]))
  );
}

describe('ScheduleList (MYK9-3463)', () => {
  // The list opens on today's day, so today is fixed before the fixture weekend.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-20T12:00:00Z'));
    exportRowsCsv.mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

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

  it('registers an export of the whole show, rings only where posted', () => {
    renderList();
    expect(pageExport.enabled).toBe(true);
    pageExport.run();
    expect(exportRowsCsv.mock.calls[0]![0]).toBe('classes');
    const rows = exportedRows();
    expect(rows).toHaveLength(16);
    expect(rows[0]).toMatchObject({
      Element: 'Interior',
      Level: 'Master',
      Judge: 'Pat Donovan',
      Ring: null,
      Status: 'Not started',
      Entries: 4,
    });
    expect(rows.find(r => r.Element === 'Container')?.Ring).toBe('1');
  });

  it('exports only what the search and Mine only leave', async () => {
    const user = userEvent.setup();
    renderList();
    await user.click(screen.getByRole('switch', { name: 'Mine only' }));
    await user.type(screen.getByRole('textbox'), 'container');
    pageExport.run();
    // Of 16 classes: the viewer's Container Novice, in each of the first day's trials.
    expect(exportedRows().map(r => [r.Element, r.Level])).toEqual([
      ['Container', 'Novice'],
      ['Container', 'Novice'],
    ]);
  });

  it('reads "Awaiting results" after the trial day, and says when no judge is named', () => {
    vi.setSystemTime(new Date('2027-01-05T12:00:00Z'));
    renderList(scheduleFixture().map(c => ({ ...c, judgeName: '' })));
    expect(screen.getAllByText('Awaiting results')).toHaveLength(4);
    expect(screen.getByText(/Judge to be announced/)).toBeInTheDocument();
  });

  it('only reads: a row is a link, with nothing to select or edit', () => {
    renderList();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  });

  it.each([
    ['with classes', scheduleFixture()],
    ['before any class is set up', []],
  ])('links to the trial details %s', (_, classes) => {
    renderList(classes);
    expect(screen.getByRole('link', { name: 'Trial details' })).toHaveAttribute(
      'href',
      '/shows/show-1?tab=schedule#trials'
    );
  });

  it('keeps the trial details while searching', async () => {
    const user = userEvent.setup();
    renderList();
    await user.type(screen.getByRole('textbox'), 'zzz');
    expect(screen.getByRole('link', { name: 'Trial details' })).toBeInTheDocument();
    expect(pageExport.enabled).toBe(false);
  });

  it('says so when no classes are set up', () => {
    renderList([]);
    expect(screen.getByText("Classes for this show haven't been set up yet.")).toBeInTheDocument();
  });
});
