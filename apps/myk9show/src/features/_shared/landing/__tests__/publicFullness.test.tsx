import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fromAny } from '@total-typescript/shoehorn';
import { render } from '@/test/utils/testUtils';
import { supabase } from '@/lib/supabase';
import type { Show } from '@/types/show-types';
import { OfferedClassesSection } from '../OfferedClassesSection';
import {
  summarizeFullness,
  usePublicShowFullness,
  type PublicFullnessRow,
} from '../publicFullness';

const rpc = vi.spyOn(supabase, 'rpc') as unknown as ReturnType<typeof vi.fn>;

const row = (class_id: string, over: Partial<PublicFullnessRow> = {}): PublicFullnessRow => ({
  class_id,
  full: false,
  waitlist_open: false,
  show_full: false,
  ...over,
});

const SHOW = fromAny<Show, unknown>({
  id: 'show-1',
  name: 'Heartland',
  trials: [
    {
      id: 't1',
      name: 'Saturday Trial',
      classes: [
        { id: 'a', element: 'Interior', level: 'Novice', section: 'A' },
        { id: 'b', element: 'Interior', level: 'Novice', section: 'B' },
        { id: 'c', element: 'Interior', level: 'Advanced' },
        { id: 'd', element: 'Container', level: 'Novice', section: 'A' },
        { id: 'e', element: 'Container', level: 'Novice', section: 'B' },
      ],
    },
  ],
});

const element = (name: string) =>
  screen.getByText(name).closest('[data-testid="offered-classes-element"]');

describe('summarizeFullness', () => {
  it('says nothing when the read returned no rows', () => {
    expect(summarizeFullness([])).toEqual({
      classes: new Map(),
      showFull: false,
      showWaitlist: false,
    });
  });

  it('keeps full classes only, split by whether a waitlist takes them', () => {
    const summary = summarizeFullness([
      row('a', { full: true, waitlist_open: true }),
      row('b', { full: true }),
      row('c'),
    ]);
    expect([...summary.classes]).toEqual([
      ['a', 'waitlist'],
      ['b', 'full'],
    ]);
    expect(summary.showFull).toBe(false);
  });

  it('calls the show full when every class is, or the show total is reached', () => {
    expect(summarizeFullness([row('a', { full: true })])).toMatchObject({
      showFull: true,
      showWaitlist: false,
    });
    expect(
      summarizeFullness([row('a', { full: true, waitlist_open: true, show_full: true })])
    ).toMatchObject({ showFull: true, showWaitlist: true });
  });
});

describe('OfferedClassesSection full states', () => {
  beforeEach(() => {
    rpc.mockReset();
  });

  it('marks a level once when all its sections match, and per section when they differ', async () => {
    rpc.mockResolvedValue({
      data: [
        row('a', { full: true, waitlist_open: true }),
        row('b', { full: true, waitlist_open: true }),
        row('c'),
        row('d', { full: true }),
        row('e'),
      ],
      error: null,
    });

    render(<OfferedClassesSection show={SHOW} />);

    await waitFor(() => expect(screen.getAllByTestId('offered-class-state')).toHaveLength(2));
    expect(rpc).toHaveBeenCalledWith('get_public_show_fullness', { p_show_id: 'show-1' });
    expect(element('Interior')).toHaveTextContent('Novice A, BFull, waitlist · Advanced');
    expect(element('Container')).toHaveTextContent('Novice AFull, B');
  });

  it('marks nothing when the read fails', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'function does not exist' } });

    render(<OfferedClassesSection show={SHOW} />);

    await waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(screen.queryByTestId('offered-class-state')).not.toBeInTheDocument();
    expect(element('Interior')).toHaveTextContent('Novice A, B · Advanced');
  });

  it('does not ask once entries have closed', () => {
    rpc.mockResolvedValue({ data: [], error: null });
    render(
      <OfferedClassesSection
        show={{ ...SHOW, entryOpenDate: '2020-01-01', entryCloseDate: '2020-02-01' }}
      />
    );
    expect(rpc).not.toHaveBeenCalledWith('get_public_show_fullness', expect.anything());
  });
});

describe('usePublicShowFullness refresh', () => {
  it('states nothing once a refresh fails, rather than the cached answer', async () => {
    rpc.mockReset();
    rpc.mockResolvedValueOnce({ data: [row('a', { full: true })], error: null });
    rpc.mockResolvedValue({ data: null, error: { message: 'offline' } });
    const client = new QueryClient();
    const { result } = renderHook(() => usePublicShowFullness(SHOW), {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    await waitFor(() => expect(result.current.showFull).toBe(true));

    await act(() => client.refetchQueries());

    await waitFor(() => expect(result.current.showFull).toBe(false));
  });
});
