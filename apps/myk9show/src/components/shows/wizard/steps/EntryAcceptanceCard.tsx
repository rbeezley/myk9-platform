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
import { DraftNativeInput } from './DraftNativeInput';
import { wizardDrawPeriodProblem, wizardDrawWindowProblem } from './wizardDrawProblems';
import { WaitListSettingSwitch } from '@/components/shows/WaitListSettingSwitch';
import { useWizardStore } from '@/store/wizardStore';
import {
  DEFAULT_ENTRY_ACCEPTANCE,
  type WizardEntryAcceptance,
} from '@/store/wizardStore.entryAcceptance';

/**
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
  // Half-typed dates and times (DraftNativeInput): said while typing, never stored.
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
          it later in Edit show, under Waitlist &amp; draw, until the show has entries.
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
                <DraftNativeInput
                  id="wizard-draw-close-date"
                  type="date"
                  className="min-h-11 w-auto"
                  aria-describedby="wizard-draw-close-help"
                  aria-invalid={!!drawProblem}
                  stored={stored.drawCloseDate ?? ''}
                  onIncomplete={setBadClose}
                  onCommit={next => {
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
                <DraftNativeInput
                  id="wizard-draw-close-time"
                  type="time"
                  className="min-h-11 w-auto"
                  aria-label="Draw period ending time"
                  disabled={!stored.drawCloseDate}
                  stored={
                    stored.drawCloseDate ? (stored.drawCloseTime ?? DEFAULT_ENTRY_CLOSE_TIME) : ''
                  }
                  emptyValue={DEFAULT_ENTRY_CLOSE_TIME}
                  onIncomplete={setBadCloseTime}
                  onCommit={next => change({ drawCloseTime: next ?? DEFAULT_ENTRY_CLOSE_TIME })}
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
              <DraftNativeInput
                id="wizard-draw-held-date"
                type="date"
                className="min-h-11 w-auto"
                aria-describedby="wizard-draw-held-help"
                aria-invalid={badHeld}
                stored={stored.drawHeldOn ?? ''}
                onIncomplete={setBadHeld}
                onCommit={next => change({ drawHeldOn: next })}
              />
              <p
                id="wizard-draw-held-help"
                className={badHeld ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}
                role={badHeld ? 'alert' : undefined}
              >
                {badHeld
                  ? 'Enter the whole date, or clear the field.'
                  : 'The premium states it. Add the time and place in Edit show, under Waitlist & draw.'}
              </p>
            </div>
          </div>
        )}
        <WaitListSettingSwitch
          id="wizard-allow-waitlists"
          label="Allow waitlists"
          help={
            stored.allowWaitlists
              ? "When a class, a trial or a judge's day is full, new entries join the waitlist."
              : "When a class, a trial or a judge's day is full, new entries are turned away."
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
