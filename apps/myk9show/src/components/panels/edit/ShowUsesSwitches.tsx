/**
 * MYK9-1685: the "This show uses…" section of Edit show > Venue & policies. The switches say
 * which optional tools this show runs; a secretary who never opens them gets the bare-minimum app.
 *
 * Each switch saves on its own, like the venue cards, and is NOT part of the Edit form's dirty
 * state. The SHOW_USES_ROWS are columns on `shows` and ride the replicated `updateShow` path, so a
 * flip made offline queues and syncs. Self check-in and results privacy (MYK9-969, moved here from
 * the retired Visibility settings sheet by MYK9-2709) are `show_visibility_settings` columns,
 * online-only writes, so they are disabled with a reason while offline.
 *
 * Turning a tool off hides its Show Desk Actions row and deletes nothing; turning it back on
 * restores the row with its data.
 */
import { toast } from 'sonner';
import { Switch } from '@/components/ui/switch';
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
import type { Show } from '@/types/show-types';

type UsesField = 'usesDeviceScoring' | 'usesPaperPacket' | 'usesVolunteers' | 'publishesOwnPremium';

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
  {
    field: 'publishesOwnPremium',
    label: 'We publish our own premium list',
    description:
      'Your club shares its own premium list, uploaded or linked on the Details tab, so myK9 stops reminding you to publish one.',
    fallback: false,
  },
];

function SwitchRow({
  id,
  label,
  description,
  checked,
  disabled,
  note,
  onChange,
}: {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  note?: string | undefined;
  onChange: (next: boolean) => void;
}) {
  const describedBy = `${id}-desc`;
  return (
    // The row, not the switch, is what a deep link scrolls to: Base UI puts the switch's id on a
    // hidden 1x1 input at the top-left of the page, which is nowhere near the visible control.
    <div
      id={`${id.replace('show-uses-', 'show-uses-row-')}`}
      tabIndex={-1}
      className="flex items-center justify-between gap-3 rounded-md border px-3 py-2"
    >
      <div className="min-w-0">
        <p className="text-sm font-medium">{label}</p>
        <p id={describedBy} className="text-xs text-muted-foreground">
          {description}
          {note ? ` ${note}` : ''}
        </p>
      </div>
      {/* 44px tap row enlarges the hit area around the ~20px switch (PRODUCT.md touch floor). */}
      <label
        htmlFor={id}
        className="flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center"
      >
        <Switch
          id={id}
          aria-label={label}
          aria-describedby={describedBy}
          checked={checked}
          onCheckedChange={onChange}
          disabled={disabled ?? false}
        />
      </label>
    </div>
  );
}

export function ShowUsesSwitches({ showId }: { showId: string }) {
  const show = useShowStore(state => state.shows.find(candidate => candidate.id === showId));
  const updateShow = useShowStore(state => state.updateShow);
  const settings = useShowSettings(showId);
  const updateCheckin = useUpdateShowCheckin();
  const updatePrivacy = useUpdateShowResultsPrivacy();
  // Offline, or online with Supabase unreachable (MYK9-864): the settings writes cannot land.
  const browserOnline = useIsOnline();
  const serverReachable = useServerReachable();
  const online = browserOnline && serverReachable;

  async function setField(field: UsesField, next: boolean) {
    try {
      await updateShow(showId, { [field]: next } as Partial<Show>);
    } catch {
      toast.error(SHOW_SETTINGS_COPY.showSwitchFailed);
    }
  }

  function setSelfCheckin(next: boolean) {
    updateCheckin.mutate(
      { showId, enabled: next },
      {
        onSuccess: () => toast.success(`Self check-in ${next ? 'enabled' : 'disabled'} for show`),
        onError: () => toast.error(SHOW_SETTINGS_COPY.showCheckinFailed),
      }
    );
  }

  /** MYK9-969's show-wide switch; it only ever adds privacy, never makes a result public. */
  function setResultsPrivate(next: boolean) {
    updatePrivacy.mutate(
      { showId, resultsPrivate: next },
      {
        onSuccess: () =>
          toast.success(
            next
              ? 'Results are now private for this show'
              : 'Results privacy follows each exhibitor'
          ),
        onError: () => toast.error(SHOW_SETTINGS_COPY.showPrivacyFailed),
      }
    );
  }

  const selfCheckin = settings.data?.selfCheckinEnabled;
  const resultsPrivate = settings.data?.resultsPrivate;
  // MYK9-865: a read that failed with nothing cached must not pass for "off"; a failed refresh
  // over cached values says they may be out of date.
  const loadFailed = settings.isError && settings.data === undefined;
  const refreshFailed = settings.isError && settings.data !== undefined;

  return (
    <section aria-labelledby="show-uses-heading" className="space-y-2">
      <h3 id="show-uses-heading" className="text-base font-semibold">
        This show uses…
      </h3>
      <p className="text-sm text-muted-foreground">
        Turn off what you do not need. Nothing is deleted; turn a tool back on any time.
      </p>
      <SwitchRow
        id="show-uses-self-checkin"
        label="Exhibitor self check-in"
        description="Shows the Self check-in row so exhibitors can check themselves in."
        checked={selfCheckin ?? true}
        disabled={selfCheckin === undefined || !online || updateCheckin.isPending}
        note={!online ? 'Needs a connection to change.' : undefined}
        onChange={setSelfCheckin}
      />
      {/* No switch until the value is known: an unchecked switch would read as "not private". */}
      {resultsPrivate === undefined ? (
        <div className="rounded-md border px-3 py-2">
          <p className="text-sm font-medium">Keep this show&apos;s results private</p>
          <p className="text-xs text-muted-foreground">Privacy setting unavailable right now.</p>
        </div>
      ) : (
        <SwitchRow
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
          onChange={setResultsPrivate}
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
        <SwitchRow
          key={row.field}
          id={`show-uses-${row.field}`}
          label={row.label}
          description={row.description}
          checked={show?.[row.field] ?? row.fallback}
          disabled={!show}
          onChange={next => void setField(row.field, next)}
        />
      ))}
    </section>
  );
}
