/**
 * WaitListSettingsCard
 *
 * Configures whether the show takes waitlists at all (MYK9-1019), whether open
 * spots are offered automatically (MYK9-1003), and waitlist capacity and the
 * mail-in reservation strategy.
 * The read lives in `waitListSettingsQuery.ts`, shared with the offer dialog.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { DrawSettingsFields } from './DrawSettingsFields';
import type { WaitListShowConfig, MailInStrategy } from '@/types/waitlist-types';
import { waitListSettingsQueryOptions } from './waitListSettingsQuery';
import type { EntryMethod } from './useWaitListSwitch';
import { WaitListSettingSwitch } from './WaitListSettingSwitch';
import {
  useSaveWaitListSettings,
  WaitListSaveError,
  configPayload,
} from './useSaveWaitListSettings';
import { useStagedCard } from '@/components/panels/edit/stagedCards';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface DraftEntryWindow {
  entryOpenDate?: string | undefined;
  entryOpenTime?: string | undefined;
  entryCloseDate?: string | undefined;
  entryCloseTime?: string | undefined;
}

interface WaitListSettingsCardProps {
  showId: string;
  /** Entry dates changed on the same page and not saved yet (MYK9-3697). */
  draftWindow?: DraftEntryWindow | undefined;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function WaitListSettingsCard({ showId, draftWindow }: WaitListSettingsCardProps) {
  const { data, isLoading, isError: loadFailed } = useQuery(waitListSettingsQueryOptions(showId));

  const [form, setForm] = useState<WaitListShowConfig>({
    defaultJudgeDayCapacity: 125,
    mailInStrategy: 'none',
    mailInValue: null,
    mailInDeadline: null,
    mailInAutoRelease: false,
    mailInReleaseDate: null,
    waitlistPaymentDeadlineHours: 48,
    waitlistLimit: null,
    waitlistCloseDate: null,
    waitlistCloseTime: null,
  });
  // The switches and the entry method are staged with the rest and written by Save Changes.
  const [allowWaitlists, setAllowWaitlists] = useState(false);
  const [autoOffer, setAutoOffer] = useState(true);
  const [entryMethod, setEntryMethod] = useState<EntryMethod>('first_received');
  const isDirty = useRef(false);
  const [touched, setTouched] = useState(false);

  // Sync remote data into form only on initial load — never overwrite in-progress edits
  useEffect(() => {
    if (data && !isDirty.current) {
      /* eslint-disable react-hooks/set-state-in-effect */
      setForm(data.config);
      setAllowWaitlists(data.allowWaitlists);
      setAutoOffer(data.autoOffer);
      setEntryMethod(data.entryMethod);
      /* eslint-enable react-hooks/set-state-in-effect */
    }
  }, [data]);

  const mutation = useSaveWaitListSettings(showId, data);
  const saveError = mutation.error instanceof WaitListSaveError ? mutation.error : null;
  const entryMethodErrorCode =
    saveError?.step === 'entryMethod' ? saveError.detail?.code : undefined;
  // The legacy "deadline" strategy held no spots and reads as None.
  const mailInHeld = form.mailInStrategy === 'fixed' || form.mailInStrategy === 'percentage';
  // Locked until the stored settings are in hand (a failed read never unlocks the placeholders).
  const locked = !data || mutation.isPending;

  function stage(update: () => void) {
    // While a save is in flight an edit would be dropped by the save landing, so it waits.
    // Before the stored settings arrive the staged values are only placeholders: an edit then would
    // freeze them in and Save would write them over the real ones.
    if (!data || mutation.isPending) return;
    isDirty.current = true;
    setTouched(true);
    // A new edit retires any old failure.
    mutation.reset();
    update();
  }

  function updateForm(update: Partial<WaitListShowConfig>) {
    stage(() => setForm(f => ({ ...f, ...update })));
  }

  // The legacy "deadline" strategy reads as None, and saving clears it, so it counts as a change.
  const hasChanges =
    !!data &&
    (Object.keys(configPayload(form, data.config)).length > 0 ||
      allowWaitlists !== data.allowWaitlists ||
      autoOffer !== data.autoOffer ||
      entryMethod !== data.entryMethod);

  const strategy = form.mailInStrategy;
  // Entries close as stored: the Edit show panel can move it while this card is open.
  const entryCloseDate = draftWindow?.entryCloseDate ?? data?.config.entryCloseDate ?? null;
  const entryCloseTime = draftWindow?.entryCloseTime ?? data?.config.entryCloseTime ?? null;
  const limitInvalid =
    form.waitlistLimit !== null &&
    (!Number.isInteger(form.waitlistLimit) || form.waitlistLimit < 1);
  // The database refuses a held-spots strategy with no number (shows_mail_in_value_required).
  const valueMissing =
    (strategy === 'fixed' || strategy === 'percentage') && form.mailInValue === null;
  // The waitlist ends no later than entries do (the server holds it to the entry close).
  const closeTooLate =
    !!form.waitlistCloseDate &&
    !!entryCloseDate &&
    `${form.waitlistCloseDate} ${form.waitlistCloseTime ?? '23:59'}` >
      `${entryCloseDate} ${entryCloseTime ?? '23:59'}`;

  // `touched` keeps the legacy "deadline" case above from reading as a change to save.
  const { cardRef } = useStagedCard({
    dirty: touched && hasChanges,
    proposes: useMemo(() => ({ entryMethod }), [entryMethod]),
    label: 'Waitlist Settings',
    problem: limitInvalid
      ? 'Enter a waitlist size of 1 or more, or leave it blank.'
      : closeTooLate
        ? 'The waitlist cannot stay open after entries close.'
        : valueMissing
          ? 'Enter how many spots to hold for mail-in entries, or set the reservation to None.'
          : null,
    save: async () => {
      await mutation.mutateAsync({ config: form, allowWaitlists, autoOffer, entryMethod });
      isDirty.current = false;
      setTouched(false);
    },
  });

  return (
    <Card ref={cardRef}>
      <CardHeader>
        <CardTitle>Waitlist Settings</CardTitle>
        <CardDescription>
          Choose whether full classes take a waitlist and how open spots are offered, and set judge
          daily capacity and mail-in rules.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <fieldset disabled={locked} className="m-0 min-w-0 space-y-6 border-0 p-0">
          {loadFailed && !data && (
            <p className="text-sm text-destructive" role="alert">
              Couldn't load these settings. Check your connection and try again.
            </p>
          )}

          {/* How entries are accepted (MYK9-3045) */}
          <div className="space-y-1">
            <Label htmlFor="entry-method">How entries are accepted</Label>
            <Select
              value={entryMethod}
              onValueChange={value => stage(() => setEntryMethod(value as EntryMethod))}
              disabled={locked}
            >
              <SelectTrigger id="entry-method">
                <SelectValue placeholder="Select a method" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="first_received">First received</SelectItem>
                <SelectItem value="random_draw" disabled={mailInHeld}>
                  Random draw
                </SelectItem>
              </SelectContent>
            </Select>
            <p className="text-sm text-muted-foreground">
              {entryMethod === 'random_draw'
                ? 'Exhibitors ask for a place without paying. When the draw period ends you run the draw: dogs drawn in get a payment link and the rest join the waitlist in drawn order while it has room (see Waitlist size). After the draw, entries are taken in the order received until entries close.'
                : 'Entries are taken in the order they are paid. A full class takes a waitlist if you allow one.'}
            </p>
            {mailInHeld && entryMethod !== 'random_draw' && (
              <p className="text-sm text-muted-foreground">
                Random draw is not available while spots are held for mail-in entries. Set the
                mail-in reservation to None first.
              </p>
            )}
            {saveError?.step === 'entryMethod' && (
              <p className="text-sm text-destructive" role="alert">
                {entryMethodErrorCode === '55000'
                  ? 'This show already has entries, a waitlist or draw requests, so how entries are accepted can no longer change.'
                  : entryMethodErrorCode === '23514'
                    ? 'Random draw is not available while spots are held for mail-in entries. Set the mail-in reservation to None first.'
                    : entryMethodErrorCode === '22023' && saveError.detail?.message
                      ? // MYK9-3070: the 7-day minimum, in the database's own plain wording.
                        saveError.detail.message
                      : "Couldn't save that change. Check your connection and try again."}
              </p>
            )}
          </div>

          {data?.entryMethod === 'random_draw' && (
            <DrawSettingsFields showId={showId} data={data} draftWindow={draftWindow} />
          )}

          {/* The show-wide waitlist switch (MYK9-1019) */}
          <WaitListSettingSwitch
            id="allow-waitlists"
            label="Allow waitlists"
            help={
              allowWaitlists
                ? "When a class, a trial or a judge's day is full, new entries join the waitlist. A class set on its own in Edit class keeps its own setting."
                : "When a class, a trial or a judge's day is full, new entries are turned away. A class set on its own in Edit class keeps its own setting."
            }
            checked={allowWaitlists}
            onCheckedChange={checked => stage(() => setAllowWaitlists(checked))}
            disabled={locked}
          />

          {/* Automatic offers (MYK9-1003) */}
          <WaitListSettingSwitch
            id="auto-offer"
            label="Offer open spots automatically"
            help={
              autoOffer
                ? 'When a spot opens, the next dog in line is offered it within 15 minutes, and you get a notification each time.'
                : 'You offer every open spot yourself, from the queue below.'
            }
            checked={autoOffer}
            onCheckedChange={checked => stage(() => setAutoOffer(checked))}
            disabled={locked}
          />

          {/* Judge Daily Capacity */}
          <div className="space-y-1">
            <Label htmlFor="judge-daily-capacity">Judge Daily Capacity</Label>
            <Input
              id="judge-daily-capacity"
              type="number"
              min={1}
              value={isLoading ? '' : form.defaultJudgeDayCapacity}
              placeholder="125"
              onChange={e => updateForm({ defaultJudgeDayCapacity: Number(e.target.value) })}
            />
          </div>

          {/* Mail-In Strategy */}
          <div className="space-y-1">
            <Label htmlFor="mail-in-strategy">Mail-In Reservation Strategy</Label>
            <Select
              disabled={locked}
              value={strategy === 'deadline' ? 'none' : strategy}
              onValueChange={value => updateForm({ mailInStrategy: value as MailInStrategy })}
            >
              <SelectTrigger id="mail-in-strategy">
                <SelectValue placeholder="Select strategy" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">None</SelectItem>
                <SelectItem value="fixed" disabled={entryMethod === 'random_draw'}>
                  Fixed Count
                </SelectItem>
                <SelectItem value="percentage" disabled={entryMethod === 'random_draw'}>
                  Percentage
                </SelectItem>
              </SelectContent>
            </Select>
            <p className="text-sm text-muted-foreground">
              {entryMethod === 'random_draw'
                ? 'A random-draw show takes no mail-in reservation: the secretary keys mailed entries into the same draw.'
                : strategy === 'fixed'
                  ? 'Hold this many spots per judge day for mail-in entries. Online entries cannot use them.'
                  : strategy === 'percentage'
                    ? 'Hold this percentage of each judge day’s capacity for mail-in entries, rounded down. Online entries cannot use them.'
                    : 'No spots are reserved for mail-in entries.'}
            </p>
            {strategy === 'deadline' && (
              <p className="text-sm text-muted-foreground">
                Deadline reservations did not hold any spots. Choose Fixed Count or Percentage to
                reserve spots, or save None to clear the old setting.
              </p>
            )}
          </div>

          {/* Conditional: fixed */}
          {strategy === 'fixed' && (
            <div className="space-y-1">
              <Label htmlFor="reserved-spots">Reserved Spots</Label>
              <Input
                id="reserved-spots"
                type="number"
                min={0}
                value={form.mailInValue ?? ''}
                placeholder="0"
                onChange={e =>
                  updateForm({ mailInValue: e.target.value ? Number(e.target.value) : null })
                }
              />
            </div>
          )}

          {/* Conditional: percentage */}
          {strategy === 'percentage' && (
            <div className="space-y-1">
              <Label htmlFor="reserved-percentage">Reserved Percentage</Label>
              <Input
                id="reserved-percentage"
                type="number"
                min={0}
                max={100}
                value={form.mailInValue ?? ''}
                placeholder="0"
                onChange={e =>
                  updateForm({ mailInValue: e.target.value ? Number(e.target.value) : null })
                }
              />
            </div>
          )}

          {/* Auto-release */}
          <div className="flex items-center gap-3">
            <Switch
              id="auto-release"
              disabled={locked}
              checked={form.mailInAutoRelease}
              onCheckedChange={checked => updateForm({ mailInAutoRelease: checked })}
            />
            <Label htmlFor="auto-release">Auto-release unused spots</Label>
          </div>

          {form.mailInAutoRelease && (
            <div className="space-y-1">
              <Label htmlFor="release-date">Release Date</Label>
              <Input
                id="release-date"
                type="date"
                value={form.mailInReleaseDate ?? ''}
                onChange={e => updateForm({ mailInReleaseDate: e.target.value || null })}
              />
            </div>
          )}

          {/* Waitlist size and closing time (MYK9-3059, AKC Scent Work Ch. 3 s.20): the premium states both */}
          <div className="space-y-1">
            <Label htmlFor="waitlist-limit">Waitlist size</Label>
            <Input
              id="waitlist-limit"
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              value={form.waitlistLimit ?? ''}
              placeholder="No limit"
              aria-invalid={limitInvalid}
              aria-describedby="waitlist-limit-help"
              onChange={e => {
                const raw = e.target.value.trim();
                updateForm({ waitlistLimit: raw === '' ? null : Number(raw) });
              }}
            />
            <p
              className={
                limitInvalid ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'
              }
              id="waitlist-limit-help"
            >
              {limitInvalid
                ? 'Enter a whole number of 1 or more, or leave it blank for no limit.'
                : 'The most entries the waitlist holds across the whole show. Once it is full, nobody can join, including you. Blank means no limit. The premium states it.'}
            </p>
          </div>

          <div className="space-y-1">
            <Label htmlFor="waitlist-close-date">Waitlist closes</Label>
            <div className="flex flex-wrap gap-3">
              <Input
                id="waitlist-close-date"
                type="date"
                className="w-auto"
                aria-describedby="waitlist-close-help"
                aria-invalid={closeTooLate}
                max={entryCloseDate ?? undefined}
                value={form.waitlistCloseDate ?? ''}
                onChange={e =>
                  updateForm({
                    waitlistCloseDate: e.target.value || null,
                    waitlistCloseTime: e.target.value ? (form.waitlistCloseTime ?? '23:59') : null,
                  })
                }
              />
              <Input
                id="waitlist-close-time"
                type="time"
                className="w-auto"
                aria-label="Waitlist closing time"
                disabled={!form.waitlistCloseDate}
                value={form.waitlistCloseDate ? (form.waitlistCloseTime ?? '23:59') : ''}
                onChange={e => updateForm({ waitlistCloseTime: e.target.value || '23:59' })}
              />
            </div>
            <p
              className={
                closeTooLate ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'
              }
              id="waitlist-close-help"
            >
              {closeTooLate
                ? 'The waitlist cannot stay open after entries close. Pick that moment or an earlier one.'
                : form.waitlistCloseDate
                  ? "After this moment, in the show's time zone, nobody can join the waitlist. Dogs already on it keep their place."
                  : 'Blank means the waitlist closes when entries close. The premium states it.'}
            </p>
          </div>

          {/* Payment deadline */}
          <div className="space-y-1">
            <Label htmlFor="payment-deadline-hours">Payment Deadline (hours)</Label>
            <Input
              id="payment-deadline-hours"
              type="number"
              min={1}
              value={form.waitlistPaymentDeadlineHours}
              placeholder="48"
              onChange={e => updateForm({ waitlistPaymentDeadlineHours: Number(e.target.value) })}
            />
          </div>

          {saveError?.step !== 'entryMethod' && mutation.isError && (
            <p className="text-sm text-destructive" role="alert">
              Couldn't save these settings. Check your connection and try again.
            </p>
          )}

          {valueMissing && (
            <p className="text-sm text-muted-foreground">
              Enter how many spots to hold for mail-in entries, or set the reservation to None.
            </p>
          )}
        </fieldset>
      </CardContent>
    </Card>
  );
}
