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
import { WaitListSettingSwitch } from '@/components/shows/WaitListSettingSwitch';
import { useWizardStore } from '@/store/wizardStore';
import {
  DEFAULT_ENTRY_ACCEPTANCE,
  type WizardEntryAcceptance,
} from '@/store/wizardStore.entryAcceptance';

/**
 * "How entries are accepted" on the Limits step (MYK9-3185): first received or random draw, whether
 * full classes take a waitlist, and how many dogs it holds. The same three settings Edit show >
 * Waitlist & draw edits later; the rest of that card (offers, mail-in hold, draw dates) keeps its
 * defaults until then.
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
  const drawn = stored.entryMethod === 'random_draw';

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
              ? 'Exhibitors ask for a place without paying. When the draw period ends you run the draw: dogs drawn in get a payment link and the rest join the waitlist in drawn order. Set the draw period in Edit show after you save.'
              : 'Entries are taken in the order they are paid.'}
          </p>
        </div>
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
