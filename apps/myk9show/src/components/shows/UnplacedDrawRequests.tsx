/**
 * MYK9-3073: the dogs the draw could not put on a full waitlist, for the secretary. She needs to know
 * which they are to tell a mailed entry's owner and sort out its payment against the classes drawn in.
 * Pages of PAGE_SIZE in drawn order, each a bounded query, so a large draw is reachable with Load more.
 */

import { useInfiniteQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase';

const PAGE_SIZE = 50;

interface UnplacedRequest {
  id: string;
  drawPosition: number;
  dogName: string;
  registeredName: string;
  className: string;
  trialName: string;
  mailed: boolean;
}

async function readUnplacedPage(showId: string, after: number): Promise<UnplacedRequest[]> {
  const { data: requests, error } = await supabase
    .from('entry_draw_requests')
    .select('id, class_id, dog_id, joined_via, draw_position')
    .eq('show_id', showId)
    .eq('status', 'unplaced')
    .gt('draw_position', after)
    .order('draw_position', { ascending: true })
    .limit(PAGE_SIZE);
  if (error) throw error;
  if (!requests || requests.length === 0) return [];
  const [classes, dogs] = await Promise.all([
    supabase
      .from('classes')
      .select('id, name, trials(name)')
      .in('id', [...new Set(requests.map(r => r.class_id))]),
    supabase
      .from('dogs')
      .select('id, call_name, name')
      .in('id', [...new Set(requests.map(r => r.dog_id))]),
  ]);
  if (classes.error) throw classes.error;
  if (dogs.error) throw dogs.error;
  const classById = new Map((classes.data ?? []).map(c => [c.id, c]));
  const dogById = new Map((dogs.data ?? []).map(d => [d.id, d]));
  return requests.map(r => {
    const dog = dogById.get(r.dog_id);
    const cls = classById.get(r.class_id);
    return {
      id: r.id,
      drawPosition: r.draw_position ?? 0,
      dogName: dog?.call_name || dog?.name || 'A dog',
      registeredName: dog?.call_name && dog.name && dog.name !== dog.call_name ? dog.name : '',
      className: cls?.name ?? 'A class',
      trialName: cls?.trials?.name ?? '',
      mailed: r.joined_via === 'mail_in',
    };
  });
}

export function UnplacedDrawRequests({ showId, total }: { showId: string; total: number }) {
  const {
    data,
    isError,
    isFetchNextPageError,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
    refetch,
  } = useInfiniteQuery({
    queryKey: ['entry-draw-unplaced', showId],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => readUnplacedPage(showId, pageParam),
    getNextPageParam: lastPage =>
      lastPage.length === PAGE_SIZE ? lastPage[lastPage.length - 1]?.drawPosition : undefined,
  });

  const rows = data?.pages.flat() ?? [];
  // The run's own count says when everything is shown, so an exact multiple of the page size
  // never offers a Load more that fetches an empty page.
  const moreToLoad = Boolean(hasNextPage) && rows.length < total;

  return (
    <div data-testid="unplaced-requests">
      <p>{total} not drawn in and the waitlist was full, so they are not on it:</p>
      <ul className="list-disc pl-5">
        {rows.map(u => (
          <li key={u.id}>
            {u.dogName}
            {u.registeredName ? ` (${u.registeredName})` : ''}, {u.className}
            {u.trialName ? ` (${u.trialName})` : ''}, draw #{u.drawPosition}
            {u.mailed ? ', mailed entry: check its payment against the classes drawn in' : ''}
          </li>
        ))}
      </ul>
      {isError && (
        <div role="alert">
          <p>
            {isFetchNextPageError
              ? 'The next dogs did not load. The ones above are still shown.'
              : rows.length === 0
                ? 'The list of dogs left off the waitlist did not load.'
                : 'The list could not be refreshed. The dogs above may be out of date.'}
          </p>
          <Button
            variant="outline"
            className="min-h-11"
            onClick={() => void (isFetchNextPageError ? fetchNextPage() : refetch())}
          >
            Try again
          </Button>
        </div>
      )}
      {moreToLoad && !isError && (
        <Button
          variant="outline"
          className="min-h-11"
          disabled={isFetchingNextPage}
          onClick={() => void fetchNextPage()}
        >
          {isFetchingNextPage ? 'Loading…' : 'Load more'}
        </Button>
      )}
    </div>
  );
}
