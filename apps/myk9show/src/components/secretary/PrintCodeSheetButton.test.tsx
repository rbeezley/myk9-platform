import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { mockSupabase } from '@/test/mocks/supabase';
import { notifications } from '@/lib/notifications';
import { PrintCodeSheetButton } from './PrintCodeSheetButton';
import { buildShowCodeSheetHtml } from './printShowCodeSheet';
import type { AccessCodeRpcRow } from './accessCodeRows';

vi.mock('@/lib/notifications', () => ({
  notifications: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));

const SHOW_ID = '63165809-e025-25c6-6cf9-979f63165809';

const row = (
  role: AccessCodeRpcRow['role'],
  passcode: string | null,
  judge?: string
): AccessCodeRpcRow => ({
  role,
  passcode,
  recoverable: passcode !== null,
  ...(judge ? { person_id: judge, judge_display_name: judge } : {}),
});

const MANAGER_ROWS = [
  row('admin', 'a4m7q'),
  row('judge', 'j8d2k', 'Amanda Reyes'),
  row('judge', null, 'Dale <Porter>'),
  row('steward', 's6t1n'),
  row('exhibitor', 'e2h5r'),
];

const win = {
  document: { write: vi.fn(), close: vi.fn() },
  focus: vi.fn(),
  print: vi.fn(),
  close: vi.fn(),
  onafterprint: null as null | (() => void),
};

function mockRead(response: {
  data: AccessCodeRpcRow[] | null;
  error: { message: string } | null;
}) {
  mockSupabase.rpc.mockImplementation(
    () => Promise.resolve(response) as unknown as ReturnType<typeof mockSupabase.rpc>
  );
}

async function tapPrint() {
  const { user } = render(
    <PrintCodeSheetButton showId={SHOW_ID} showName="Spring Trial" showDate="2027-03-13" />
  );
  await user.click(screen.getByRole('button', { name: 'Print code sheet' }));
}

describe('PrintCodeSheetButton', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reads the codes again at the tap and prints them', async () => {
    mockRead({ data: MANAGER_ROWS, error: null });

    await tapPrint();

    await waitFor(() => expect(win.print).toHaveBeenCalled());
    expect(mockSupabase.rpc).toHaveBeenCalledWith('get_show_access_codes', { p_show_id: SHOW_ID });
    expect(win.document.write).toHaveBeenCalledWith(expect.stringContaining('j8d2k'));
    expect(win.document.write).toHaveBeenCalledWith(expect.stringContaining('Mar 13, 2027'));

    win.onafterprint?.();
    expect(win.close).toHaveBeenCalled();
  });

  it('prints nothing for a reply without the Admin code', async () => {
    mockRead({ data: [row('steward', 's6t1n'), row('exhibitor', 'e2h5r')], error: null });

    await tapPrint();

    await waitFor(() => expect(win.close).toHaveBeenCalled());
    expect(win.document.write).not.toHaveBeenCalled();
    expect(notifications.error).toHaveBeenCalledWith(
      'Only the show secretary or a club admin can print the code sheet.'
    );
  });

  it('prints nothing when the codes cannot be read', async () => {
    mockRead({ data: null, error: { message: 'Failed to fetch' } });

    await tapPrint();

    await waitFor(() => expect(win.close).toHaveBeenCalled());
    expect(win.document.write).not.toHaveBeenCalled();
  });

  it('says how to print when the pop-up is blocked', async () => {
    vi.spyOn(window, 'open').mockReturnValue(null);

    await tapPrint();

    expect(notifications.error).toHaveBeenCalledWith(
      'Allow pop-ups for this site, then print again.'
    );
    expect(mockSupabase.rpc).not.toHaveBeenCalledWith('get_show_access_codes', expect.anything());
  });
});

describe('buildShowCodeSheetHtml', () => {
  const html = buildShowCodeSheetHtml({
    showName: 'Spring Trial',
    showDates: 'Mar 13–14, 2027',
    rows: MANAGER_ROWS,
    printedAt: new Date(2027, 2, 12, 19, 15),
    printedBy: 'Laura Bennett',
  });

  it('holds the judge and staff codes, never the exhibitor code', () => {
    for (const code of ['a4m7q', 'j8d2k', 's6t1n']) expect(html).toContain(code);
    expect(html).not.toContain('e2h5r');
  });

  it('keeps a judge whose code cannot be shown, with the name escaped', () => {
    expect(html).toContain('Dale &lt;Porter&gt;');
    expect(html).toContain('No saved code');
  });

  it('tightens the rows for a large judging panel', () => {
    const many = Array.from({ length: 7 }, (_, i) => row('judge', `j000${i}`, `Judge ${i}`));
    const crowded = buildShowCodeSheetHtml({
      showName: 'Spring Trial',
      showDates: '',
      rows: [...MANAGER_ROWS, ...many],
      printedAt: new Date(2027, 2, 12, 19, 15),
      printedBy: '',
    });
    expect(crowded).toContain('td{padding:4px 8px 4px 0}');
    expect(html).not.toContain('td{padding:4px 8px 4px 0}');
  });

  it('says it is private, and when and by whom it was printed', () => {
    expect(html).toContain('Keep this sheet private.');
    expect(html).toContain('Friday, March 12, 2027');
    expect(html).toContain('by Laura Bennett');
  });
});
