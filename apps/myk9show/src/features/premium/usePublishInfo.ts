import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { supabase } from '@/services/database/supabaseClient';
import { classifyPremiumPublishState } from '@/features/show-workbench/premiumPublishState';

export interface PublishInfo {
  /** Stored locator for state/staleness only; never use as a download href. */
  publishedLocator: string | null;
  hasPublishedPremium: boolean;
  publishedPath?: string | null;
  publishedAt: string | null;
  /**
   * Timestamp fallback for a premium with no stored fingerprint: the later of the show row and
   * the newest official change. Never the answer when {@link factsChanged} is a boolean.
   */
  updatedAt: string | null;
  /**
   * MYK9-2645: whether the facts the premium prints differ from the ones it was published from.
   * Null when that cannot be said (no stored fingerprint, or the current facts could not be
   * read), and the card then falls back to {@link updatedAt}.
   */
  factsChanged?: boolean | null;
  /** Whether the exhibitor-facing experience snapshot is published. */
  experienceIsPublished: boolean | null;
  /** False only when the migration's versioned publish API is not installed. */
  versionedSchemaAvailable?: boolean;
}

/**
 * A premium PDF is published once a file locator (the versioned path, or the legacy URL) and
 * its publish time are both set. One rule for the secretary's card and the public pages.
 */
export function isPremiumFilePublished(row: {
  path?: string | null | undefined;
  url?: string | null | undefined;
  at?: string | null | undefined;
}): boolean {
  return Boolean((row.path || row.url) && row.at);
}

export function publishInfoQueryKey(showId: string) {
  return ['shows', showId, 'publish-info'] as const;
}

/** The publish column a missing-column error names, or null when it is some other error. */
function missingPublishColumn(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null;
  const record = error as Record<string, unknown>;
  if (record.code !== 'PGRST204' && record.code !== '42703') return null;
  const text = [record.message, record.details, record.hint]
    .filter((value): value is string => typeof value === 'string')
    .join(' ');
  if (!/column|schema cache/i.test(text)) return null;
  return (
    ['published_premium_path', 'published_premium_fingerprint'].find(name => text.includes(name)) ??
    null
  );
}

/**
 * MYK9-2471: the Chair and Secretary print on the premium but live in show_officials, whose
 * changes never touch the show row. A replace is revoke (delete) plus grant (insert), so the
 * newest created_at is the time of the latest assignment. Removing an official with no
 * replacement, and editing an official's mailing address, leave no timestamp here.
 */
async function fetchNewestOfficialChange(showId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from('show_officials')
    .select('created_at')
    .eq('show_id', showId)
    .order('created_at', { ascending: false })
    .limit(1);
  if (error) throw error;
  return (data?.[0]?.created_at as string | undefined) ?? null;
}

function laterOf(a: string | null, b: string | null): string | null {
  if (!a || !b) return a ?? b;
  return new Date(b).getTime() > new Date(a).getTime() ? b : a;
}

const PUBLISH_COLUMNS_BASE =
  'published_premium_url, published_premium_at, updated_at, experience_is_published';

/** Newest schema first; each older one is what a database that has not had a migration serves. */
const PUBLISH_COLUMN_SETS = [
  {
    columns: `published_premium_path, published_premium_fingerprint, ${PUBLISH_COLUMNS_BASE}`,
    versioned: true,
  },
  { columns: `published_premium_path, ${PUBLISH_COLUMNS_BASE}`, versioned: true },
  { columns: PUBLISH_COLUMNS_BASE, versioned: false },
] as const;

/**
 * MYK9-2645: does what the premium prints differ from what it was published from? Null when the
 * answer is unknown, so the caller keeps the timestamp rule rather than silently going quiet:
 * the current facts could not be read (offline, or the facts function failed).
 */
async function readFactsChanged(
  showId: string,
  publishedFingerprint: string
): Promise<boolean | null> {
  try {
    // Loaded here, not at the top: only a premium that looks stale needs either.
    const [{ fetchPremiumFacts }, { premiumFactsFingerprint }] = await Promise.all([
      import('./fetchPremium'),
      import('./premiumFactsFingerprint'),
    ]);
    const current = await premiumFactsFingerprint(await fetchPremiumFacts(showId));
    return current !== publishedFingerprint;
  } catch {
    return null;
  }
}

/**
 * The verdict, remembered per (show, stored fingerprint, show row time, newest official change).
 * This read runs every minute on Show Desk all show day, and the facts behind the verdict cost
 * an edge function call plus the officers and committee reads. Any write to the show or its
 * officials changes the key and forces one recompute; the React Query cache is emptied on an
 * account change. A failed read (null) is not kept: the next refetch tries again.
 */
async function factsChangedFor(
  queryClient: QueryClient | undefined,
  showId: string,
  publishedFingerprint: string,
  updatedAt: string | null,
  newestOfficialChange: string | null
): Promise<boolean | null> {
  if (!queryClient) return readFactsChanged(showId, publishedFingerprint);
  const queryKey = [
    ...publishInfoQueryKey(showId),
    'facts-verdict',
    publishedFingerprint,
    updatedAt,
    newestOfficialChange,
  ];
  const verdict = await queryClient.fetchQuery({
    queryKey,
    queryFn: async () => (await readFactsChanged(showId, publishedFingerprint)) ?? 'unknown',
    staleTime: Infinity,
    gcTime: Infinity,
  });
  if (verdict === 'unknown') {
    queryClient.removeQueries({ queryKey });
    return null;
  }
  return verdict;
}

export async function fetchPublishInfo(
  showId: string,
  queryClient?: QueryClient
): Promise<PublishInfo> {
  // Direct query bypasses the IndexedDB-replicated show row, which doesn't
  // include the post-189 premium-publish columns. Read-only and cheap.
  let data: unknown = null;
  let error: unknown = null;
  let versionedSchemaAvailable = true;
  // A database that has not had a migration yet names the column it lacks: step down to the
  // set that works without it (no path column means the oldest set of all).
  let setIndex = 0;
  for (;;) {
    const set = PUBLISH_COLUMN_SETS[setIndex]!;
    versionedSchemaAvailable = set.versioned;
    ({ data, error } = await supabase
      .from('shows')
      .select(set.columns)
      .eq('id', showId)
      .maybeSingle());
    const missing = missingPublishColumn(error);
    if (!missing || setIndex === PUBLISH_COLUMN_SETS.length - 1) break;
    setIndex = missing === 'published_premium_path' ? PUBLISH_COLUMN_SETS.length - 1 : setIndex + 1;
  }
  if (error) throw error;
  const row = data as Record<string, unknown> | null;
  const publishedPath = (row?.published_premium_path as string | null) ?? null;
  const legacyPublishedUrl = (row?.published_premium_url as string | null) ?? null;
  const publishedAt = (row?.published_premium_at as string | null) ?? null;
  const hasPublishedPremium = isPremiumFilePublished({
    path: publishedPath,
    url: legacyPublishedUrl,
    at: publishedAt,
  });
  // The timestamp rule runs first and is the whole answer while it says current (the common case,
  // with no facts read at all). Only a premium it calls stale, and that has a stored fingerprint,
  // is checked against the facts it prints: that is what clears a false alarm such as the
  // show's own status change.
  const showUpdatedAt = (row?.updated_at as string | null) ?? null;
  const newestOfficialChange = await fetchNewestOfficialChange(showId);
  const updatedAt = laterOf(showUpdatedAt, newestOfficialChange);
  const publishedFingerprint = (row?.published_premium_fingerprint as string | null) ?? null;
  const timestampSaysStale =
    classifyPremiumPublishState({
      publishedPremiumUrl: publishedPath || legacyPublishedUrl,
      publishedPremiumAt: publishedAt,
      updatedAt,
    }) === 'published-stale';
  const factsChanged =
    hasPublishedPremium && publishedFingerprint && timestampSaysStale
      ? await factsChangedFor(
          queryClient,
          showId,
          publishedFingerprint,
          showUpdatedAt,
          newestOfficialChange
        )
      : null;
  return {
    publishedLocator: legacyPublishedUrl,
    hasPublishedPremium,
    publishedPath,
    publishedAt,
    updatedAt,
    factsChanged,
    experienceIsPublished: (row?.experience_is_published as boolean | null) ?? null,
    versionedSchemaAvailable,
  };
}

export async function getFreshPremiumDownloadUrl(showId: string): Promise<string> {
  const { data, error } = await supabase.functions.invoke('get-premium-download', {
    body: { show_id: showId },
  });
  if (error) throw error;
  const url = (data as { url?: unknown } | null)?.url;
  if (typeof url !== 'string' || !url) {
    throw new Error('Premium download returned no URL');
  }
  return url;
}

/**
 * Open the published premium in a new tab. The tab opens synchronously, inside the click, so
 * a pop-up blocker allows it; the short-lived signed URL is fetched after. Resolves false when
 * the tab was blocked or the URL could not be had (the pending tab is then closed).
 */
export async function openPublishedPremium(showId: string): Promise<boolean> {
  const pendingTab = window.open('about:blank', '_blank');
  if (!pendingTab) return false;
  pendingTab.opener = null;
  try {
    pendingTab.location.href = await getFreshPremiumDownloadUrl(showId);
    return true;
  } catch {
    pendingTab.close();
    return false;
  }
}

export function usePublishInfo(showId: string | undefined, canManageShow: boolean) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: publishInfoQueryKey(showId ?? ''),
    queryFn: () => fetchPublishInfo(showId!, queryClient),
    enabled: !!showId && canManageShow,
    // A disabled observer can still expose cached data for its key. Mask the
    // result until the show-management scope is resolved so a transition from
    // manager to non-manager cannot render the previous management state.
    select: data => (canManageShow ? data : undefined),
    // Publish state is show-scoped. The app-wide previous-data placeholder can
    // otherwise make show B render show A's publish state for one frame.
    placeholderData: () => undefined,
    // This query contains only durable show publication metadata, never the
    // expiring signed download URL.
    staleTime: 60_000,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  });
}
