import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, userEvent } from '@/test/utils/testUtils';
import {
  captureCsvDownload,
  registeredPageExports,
  resetPageExports,
} from '@/test/utils/csvDownload';
import { ScheduleList } from '../ScheduleList';
import { scheduleFixture } from './scheduleFixture';

// The real export registration and CSV download run; only who is signed in is chosen.
const auth = vi.hoisted(() => ({ user: { id: 'u1' } as { id: string } | null }));
vi.mock('@/hooks/useAuthContext', () => ({ useAuthContext: () => ({ user: auth.user }) }));
const judgesQuery = vi.hoisted(() => vi.fn(() => ({ data: [] })));
vi.mock('@/hooks/queries/useJudgesWithQualifications', () => ({
  useJudgesWithQualifications: judgesQuery,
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

/** The CSV the header's Actions export writes, one object per row. */
function download(run = () => registeredPageExports()[0]!.run()) {
  const capture = captureCsvDownload();
  try {
    run();
    const [header, ...lines] = capture.csv().trim().split('\n');
    const columns = header!.split(',');
    const rows = lines.map(line => {
      const cells = line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map(c => c.replace(/^"|"$/g, ''));
      return Object.fromEntries(columns.map((column, i) => [column, cells[i]]));
    });
    return { header: header!, rows };
  } finally {
    capture.restore();
  }
}

describe('ScheduleList (MYK9-3463)', () => {
  // The list opens on today's day, so today is fixed before the fixture weekend.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-20T12:00:00Z'));
    auth.user = { id: 'u1' };
  });
  afterEach(() => {
    resetPageExports();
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
      '/shows/show-1/trials/d0t0/classes/d0t0-Container-Novice'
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

  it('registers one export of the whole show, rings only where posted', () => {
    renderList();
    // Signed in, the export is in the header's Actions menu, not repeated on the page.
    expect(screen.queryByRole('button', { name: 'Export CSV' })).not.toBeInTheDocument();
    expect(registeredPageExports().map(item => item.id)).toEqual(['classes']);
    const { header, rows } = download();
    expect(header).toBe('Trial,Element,Level,Section,Judge,Time,Ring,Status,Entries');
    expect(rows).toHaveLength(16);
    expect(rows[0]).toMatchObject({
      Element: 'Interior',
      Level: 'Master',
      Judge: 'Pat Donovan',
      Ring: '',
      Status: 'Not started',
      Entries: '4',
    });
    expect(rows.find(r => r.Element === 'Container')?.Ring).toBe('1');
  });

  it('exports only what the search and Mine only leave', async () => {
    const user = userEvent.setup();
    renderList();
    await user.click(screen.getByRole('switch', { name: 'Mine only' }));
    await user.type(screen.getByRole('textbox'), 'container');
    // Of 16 classes: the viewer's Container Novice, in each of the first day's trials.
    expect(download().rows.map(r => [r.Element, r.Level])).toEqual([
      ['Container', 'Novice'],
      ['Container', 'Novice'],
    ]);
  });

  it('keeps names that differ on screen different in the file', () => {
    const [base] = scheduleFixture();
    renderList([
      { ...base!, id: 'a', className: 'Interior Master' },
      { ...base!, id: 'b', className: 'Interior Master Preliminary' },
    ]);
    expect(download().rows.map(r => r.Level)).toEqual(['Master', 'Master Preliminary']);
  });

  it('writes "Awaiting results" for a past unscored class', () => {
    vi.setSystemTime(new Date('2027-01-05T12:00:00Z'));
    renderList();
    expect(download().rows[0]!.Status).toBe('Awaiting results');
  });

  it('gives a signed-out visitor the same export on the page', async () => {
    auth.user = null;
    const user = userEvent.setup();
    renderList();
    const button = screen.getByRole('button', { name: 'Export CSV' });
    const capture = captureCsvDownload();
    try {
      await user.click(button);
      const lines = capture.csv().trim().split('\n');
      expect(lines[0]).toBe('Trial,Element,Level,Section,Judge,Time,Ring,Status,Entries');
      expect(lines).toHaveLength(17);
    } finally {
      capture.restore();
    }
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
    expect(screen.queryByRole('toolbar', { name: 'Bulk actions' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /add classes|actions for/i })
    ).not.toBeInTheDocument();
    expect(judgesQuery).not.toHaveBeenCalled();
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
    expect(registeredPageExports()).toEqual([]);
  });

  it('says so when no classes are set up, and offers no way to add them', () => {
    renderList([]);
    expect(screen.queryByRole('button', { name: /add classes/i })).not.toBeInTheDocument();
    expect(screen.getByText("Classes for this show haven't been set up yet.")).toBeInTheDocument();
  });
});
