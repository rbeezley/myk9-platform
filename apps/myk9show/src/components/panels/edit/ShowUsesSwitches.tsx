/**
 * MYK9-1685: the "This show uses…" section of Edit show > Venue, rules & features (the own-premium switch
 * is in Premium, `OwnPremiumSwitch`, MYK9-3661). The switches say
 * which optional tools this show runs; a secretary who never opens them gets the bare-minimum app.
 *
 * Flips are staged here and written by the panel's Save Changes (MYK9-3697). The SHOW_USES_ROWS are columns on `shows` and ride the replicated `updateShow` path, so a
 * flip made offline queues and syncs. Self check-in and results privacy (MYK9-969, moved here from
 * the retired Visibility settings sheet by MYK9-2709) are `show_visibility_settings` columns,
 * online-only writes, so they are disabled with a reason while offline.
 *
 * Turning a tool off hides its Show Desk Actions row and deletes nothing; turning it back on
 * restores the row with its data.
 */
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useShowStore } from '@/store/showStore';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { useServerReachable } from '@/lib/serverReachability';
import { useShowSettings } from '@/hooks/queries/useShowSettingsDatabase';
import {
  useUpdateShowCheckin,
  useUpdateShowResultsPrivacy,
} from '@/hooks/mutations/useShowSettingsMutations';
import { SHOW_SETTINGS_COPY } from '@/hooks/mutations/showSettingsErrorCopy';
import { ShowSwitchRow } from './ShowSwitchRow';
import { useStagedCard } from './stagedCards';
import type { Show } from '@/types/show-types';

type UsesField = 'usesDeviceScoring' | 'usesPaperPacket' | 'usesVolunteers';

interface ShowUsesRow {
  field: UsesField;
  label: string;
  description: string;
  /**
   * What the switch reads as before the show's row carries a value. It matches the Actions row,
   * which stays visible while the value is unknown, so a cached pre-migration show never shows an
   * "off" switch beside a visible row.
   */
  fallback: boolean;
}

const SHOW_USES_ROWS: readonly ShowUsesRow[] = [
  {
    field: 'usesDeviceScoring',
    label: 'Judges score on devices',
    description: 'Shows the Access codes row so judges and ringside can sign in on their phones.',
    fallback: true,
  },
  {
    field: 'usesPaperPacket',
    label: 'Emailed before-trial packet',
    description:
      'A printed backup packet of each trial day, kept in the trial box. myK9 emails it to the secretary and the club administrators the evening before, and reminds them to print it.',
    fallback: true,
  },
  {
    field: 'usesVolunteers',
    label: 'Volunteer tracking',
    description: 'Shows the Volunteers row for helper assignments and gaps.',
    fallback: true,
  },
];

export function ShowUsesSwitches({ showId }: { showId: string }) {
  const show = useShowStore(state => state.shows.find(candidate => candidate.id === showId));
  const updateShow = useShowStore(state => state.updateShow);
  const settings = useShowSettings(showId);
  // Saved by the panel's Save: offline must fail it, not leave it waiting for a connection.
  const updateCheckin = useUpdateShowCheckin({ networkMode: 'always' });
  const updatePrivacy = useUpdateShowResultsPrivacy({ networkMode: 'always' });
  // Offline, or online with Supabase unreachable (MYK9-864): the settings writes cannot land.
  const browserOnline = useIsOnline();
  const serverReachable = useServerReachable();
  const online = browserOnline && serverReachable;

  // Only what differs from the saved value is written.
  const [draft, setDraft] = useState<Partial<Record<UsesField, boolean>>>({});
  const [draftCheckin, setDraftCheckin] = useState<boolean | null>(null);
  const [draftPrivate, setDraftPrivate] = useState<boolean | null>(null);

  const savedCheckin = settings.data?.selfCheckinEnabled;
  const savedPrivate = settings.data?.resultsPrivate;
  const selfCheckin = draftCheckin ?? savedCheckin;
  const resultsPrivate = draftPrivate ?? savedPrivate;
  const savedUse = (row: ShowUsesRow) => show?.[row.field] ?? row.fallback;
  const shownUse = (row: ShowUsesRow) => draft[row.field] ?? savedUse(row);

  const checkinMoved = draftCheckin !== null && draftCheckin !== savedCheckin;
  const privacyMoved = draftPrivate !== null && draftPrivate !== savedPrivate;
  const movedRows = show ? SHOW_USES_ROWS.filter(row => shownUse(row) !== savedUse(row)) : [];

  /** Rejects on the first write that fails, after saying which. */
  async function write(run: () => Promise<unknown>, failure: string) {
    try {
      await run();
    } catch (error) {
      toast.error(failure);
      throw error;
    }
  }

  const { cardRef } = useStagedCard({
    dirty: checkinMoved || privacyMoved || movedRows.length > 0,
    label: 'This show uses',
    save: async () => {
      if (checkinMoved) {
        await write(
          () => updateCheckin.mutateAsync({ showId, enabled: draftCheckin }),
          SHOW_SETTINGS_COPY.showCheckinFailed
        );
        setDraftCheckin(null);
      }
      if (privacyMoved) {
        await write(
          () => updatePrivacy.mutateAsync({ showId, resultsPrivate: draftPrivate }),
          SHOW_SETTINGS_COPY.showPrivacyFailed
        );
        setDraftPrivate(null);
      }
      if (movedRows.length > 0) {
        const changes = Object.fromEntries(movedRows.map(row => [row.field, shownUse(row)]));
        await write(
          () => updateShow(showId, changes as Partial<Show>),
          SHOW_SETTINGS_COPY.showSwitchFailed
        );
        setDraft({});
      }
    },
  });

  // MYK9-865: a read that failed with nothing cached must not pass for "off"; a failed refresh
  // over cached values says they may be out of date.
  const loadFailed = settings.isError && settings.data === undefined;
  const refreshFailed = settings.isError && settings.data !== undefined;

  return (
    <section ref={cardRef} aria-labelledby="show-uses-heading" className="space-y-2">
      <h3 id="show-uses-heading" className="text-base font-semibold">
        This show uses…
      </h3>
      <p className="text-sm text-muted-foreground">
        Turn off what you do not need. Nothing is deleted; turn a tool back on any time.
      </p>
      <ShowSwitchRow
        id="show-uses-self-checkin"
        label="Exhibitor self check-in"
        description="Shows the Self check-in row so exhibitors can check themselves in."
        checked={selfCheckin ?? true}
        disabled={selfCheckin === undefined || !online || updateCheckin.isPending}
        note={!online ? 'Needs a connection to change.' : undefined}
        onChange={setDraftCheckin}
      />
      {/* No switch until the value is known: an unchecked switch would read as "not private". */}
      {resultsPrivate === undefined ? (
        <div className="rounded-md border px-3 py-2">
          <p className="text-sm font-medium">Keep this show&apos;s results private</p>
          <p className="text-xs text-muted-foreground">Privacy setting unavailable right now.</p>
        </div>
      ) : (
        <ShowSwitchRow
          id="show-uses-results-private"
          label="Keep this show's results private"
          description={
            resultsPrivate
              ? 'Only each exhibitor (for their own dogs) and show staff see results. Reports are unchanged.'
              : "Each exhibitor's own privacy setting decides. Results are public only when everyone on the entry opted in."
          }
          checked={resultsPrivate}
          disabled={!online || updatePrivacy.isPending}
          note={!online ? 'Needs a connection to change.' : undefined}
          onChange={setDraftPrivate}
        />
      )}
      {(loadFailed || refreshFailed) && (
        <div role="status" className="flex items-center justify-between gap-3 px-1 text-xs">
          <span className="text-muted-foreground">
            {loadFailed
              ? "Couldn't load self check-in and results privacy."
              : "Couldn't refresh self check-in and results privacy. They may be out of date."}
          </span>
          <Button type="button" variant="outline" size="sm" onClick={() => void settings.refetch()}>
            Try again
          </Button>
        </div>
      )}
      {SHOW_USES_ROWS.map(row => (
        <ShowSwitchRow
          key={row.field}
          id={`show-uses-${row.field}`}
          label={row.label}
          description={row.description}
          checked={shownUse(row)}
          disabled={!show}
          onChange={next => setDraft(current => ({ ...current, [row.field]: next }))}
        />
      ))}
    </section>
  );
}
