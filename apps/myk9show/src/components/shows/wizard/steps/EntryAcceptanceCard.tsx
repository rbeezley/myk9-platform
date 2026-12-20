import React, { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { DEFAULT_ENTRY_CLOSE_TIME } from '@/features/_shared/entryWindowMoment';
import { wizardDrawPeriodProblem, wizardDrawWindowProblem } from './wizardDrawProblems';
import { WaitListSettingSwitch } from '@/components/shows/WaitListSettingSwitch';
import { useWizardStore } from '@/store/wizardStore';
import {
  DEFAULT_ENTRY_ACCEPTANCE,
  type WizardEntryAcceptance,
} from '@/store/wizardStore.entryAcceptance';

/**
 * The three draw date inputs are uncontrolled on purpose: the browser owns a half-typed date or time
 * while the secretary edits it, and only a complete value or an intentional clear reaches the store
 * (a controlled input snaps back to the old value and cuts into keyboard entry, Codex PR 5510 r2).
 *
 * "How entries are accepted" on the Limits step (MYK9-3185): first received or random draw, whether
 * full classes take a waitlist, and how many dogs it holds. The same three settings Edit show >
 * Waitlist & draw edits later; the rest of that card (offers, mail-in hold) keeps its defaults until
 * then. A random draw also takes its draw period end and the day it is held (MYK9-3270).
 */
export const EntryAcceptanceCard: React.FC = () => {
  const stored = useWizardStore(state => state.entryAcceptance) ?? DEFAULT_ENTRY_ACCEPTANCE;
  const [limitDraft, setLimitDraft] = useState(
    stored.waitlistLimit === null ? '' : String(stored.waitlistLimit)
  );
  const change = (patch: Partial<WizardEntryAcceptance>) =>
    useWizardStore.setState(state => ({
      entryAcceptance: { ...(state.entryAcceptance ?? DEFAULT_ENTRY_ACCEPTANCE), ...patch },
      isDirty: true,
    }));
  // A half-typed date or time reads as empty with validity.badInput: not a wish to clear it, so it
  // changes nothing stored (as DrawPeriodField does).
  const [badClose, setBadClose] = useState(false);
  const [badCloseTime, setBadCloseTime] = useState(false);
  const [badHeld, setBadHeld] = useState(false);
  const drawn = stored.entryMethod === 'random_draw';
  const show = useWizardStore(state => state.show);
  const periodProblem = wizardDrawPeriodProblem(stored, show);
  const windowProblem = periodProblem ? null : wizardDrawWindowProblem(stored, show);
  const drawProblem =
    badClose || badCloseTime
      ? 'Enter the whole date and time, or clear the field.'
      : (periodProblem ?? windowProblem);

  return (
    <Card data-testid="entry-acceptance-card">
      <CardHeader>
        <CardTitle>How entries are accepted</CardTitle>
        <p className="text-sm text-muted-foreground">
          Optional. Leave this as it is for first received with no waitlist. You can change any of
          it later in Edit show, on the Waitlist &amp; draw tab, until the show has entries.
        </p>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="space-y-1">
          <Label htmlFor="wizard-entry-method">Entry method</Label>
          <Select
            value={stored.entryMethod}
            onValueChange={value =>
              change({ entryMethod: value as WizardEntryAcceptance['entryMethod'] })
            }
          >
            <SelectTrigger id="wizard-entry-method">
              <SelectValue placeholder="Select a method" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="first_received">First received</SelectItem>
              <SelectItem value="random_draw">Random draw</SelectItem>
            </SelectContent>
          </Select>
          <p className="text-sm text-muted-foreground">
            {drawn
              ? 'Exhibitors ask for a place without paying. When the draw period ends you run the draw: dogs drawn in get a payment link and the rest join the waitlist in drawn order. Set when the draw period ends below.'
              : 'Entries are taken in the order they are paid.'}
          </p>
        </div>
        {drawn && (
          <div className="space-y-4" data-testid="wizard-draw-dates">
            <div className="space-y-1">
              <Label htmlFor="wizard-draw-close-date">Draw period ends</Label>
              <div className="flex flex-wrap gap-3">
                <Input
                  id="wizard-draw-close-date"
                  type="date"
                  className="min-h-11 w-auto"
                  aria-describedby="wizard-draw-close-help"
                  aria-invalid={!!drawProblem}
                  defaultValue={stored.drawCloseDate ?? ''}
                  onChange={event => {
                    setBadClose(event.target.validity.badInput);
                    if (event.target.validity.badInput) return;
                    const next = event.target.value || null;
                    if (!next) setBadCloseTime(false);
                    // Clearing the date clears the time with it; a date alone ends at the usual closing time.
                    change({
                      drawCloseDate: next,
                      drawCloseTime: next
                        ? (stored.drawCloseTime ?? DEFAULT_ENTRY_CLOSE_TIME)
                        : null,
                    });
                  }}
                />
                <Input
                  key={stored.drawCloseDate ? 'time-on' : 'time-off'}
                  id="wizard-draw-close-time"
                  type="time"
                  className="min-h-11 w-auto"
                  aria-label="Draw period ending time"
                  disabled={!stored.drawCloseDate}
                  defaultValue={
                    stored.drawCloseDate ? (stored.drawCloseTime ?? DEFAULT_ENTRY_CLOSE_TIME) : ''
                  }
                  onChange={event => {
                    setBadCloseTime(event.target.validity.badInput);
                    if (event.target.validity.badInput) return;
                    change({ drawCloseTime: event.target.value || DEFAULT_ENTRY_CLOSE_TIME });
                  }}
                />
              </div>
              <p
                id="wizard-draw-close-help"
                className={
                  drawProblem ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'
                }
                role={drawProblem ? 'alert' : undefined}
              >
                {drawProblem ??
                  'Exhibitors can enter the draw until this moment. Entries need to stay open at least 7 days before it. Leave it empty and the draw period ends when entries close.'}
              </p>
            </div>
            <div className="space-y-1">
              <Label htmlFor="wizard-draw-held-date">Day the draw is held</Label>
              <Input
                id="wizard-draw-held-date"
                type="date"
                className="min-h-11 w-auto"
                aria-describedby="wizard-draw-held-help"
                defaultValue={stored.drawHeldOn ?? ''}
                aria-invalid={badHeld}
                onChange={event => {
                  setBadHeld(event.target.validity.badInput);
                  if (event.target.validity.badInput) return;
                  change({ drawHeldOn: event.target.value || null });
                }}
              />
              <p
                id="wizard-draw-held-help"
                className={badHeld ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}
                role={badHeld ? 'alert' : undefined}
              >
                {badHeld
                  ? 'Enter the whole date, or clear the field.'
                  : 'The premium states it. Add the time and place in Edit show, on the Waitlist & draw tab.'}
              </p>
            </div>
          </div>
        )}
        <WaitListSettingSwitch
          id="wizard-allow-waitlists"
          label="Allow waitlists"
          help={
            stored.allowWaitlists
              ? "When a class or a judge's day is full, new entries join the waitlist."
              : "When a class or a judge's day is full, new entries are turned away."
          }
          checked={stored.allowWaitlists}
          onCheckedChange={checked => change({ allowWaitlists: checked })}
          disabled={false}
        />
        {stored.allowWaitlists && (
          <div className="space-y-1">
            <Label htmlFor="wizard-waitlist-limit">Waitlist size</Label>
            <Input
              id="wizard-waitlist-limit"
              inputMode="numeric"
              autoComplete="off"
              placeholder="No limit"
              value={limitDraft}
              onChange={event => {
                // Whole numbers 1 to 99999 only, like the entry-limit boxes: no zero, no leading zero.
                const digits = event.target.value.replace(/\D/g, '').replace(/^0+/, '').slice(0, 5);
                setLimitDraft(digits);
                change({ waitlistLimit: digits === '' ? null : Number(digits) });
              }}
            />
            <p className="text-sm text-muted-foreground">
              Most dogs the waitlist holds. Leave it empty for no limit.
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
};
