import React, { Suspense, useCallback, useMemo } from 'react';
import { RequiredLegend, RequiredMark } from '@/components/common/RequiredMark';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import type { ShowDraft } from '@/store/wizardStore';
import { ORGANIZATIONS } from '../ShowDetailsStep.types';
import { SectionHeading } from './SectionHeading';
import {
  PremiumOrganizationTag,
  PremiumSource,
  PremiumTag,
} from '@/features/premium-import/PremiumFieldReview';
import { VenuePinMap } from '@/components/common/LazyComponents';
import { invalidateVenuePinIfLocationChanged } from '@/features/maps/invalidateVenuePin';
import { VenueAddressAutocomplete } from '@/features/maps/VenueAddressAutocomplete';
import { useVenueAutoLocate, useVenuePinLocator } from '@/features/maps/useVenuePinLocator';
import type { VenuePinValue } from '@/features/maps/normalizePinValue';
import { resolveBrowserTrialTimezone } from '@/features/registries';
import { buildTrialTimezoneOptions } from '@/data/trialTimezones';
import { FieldError, useFieldError } from '@/components/forms';
import { PreviousVenuePicker } from './PreviousVenuePicker';
import { SHOW_FIELD } from '@/pages/secretary/ShowCreationWizard/wizardFieldIds';

interface BasicsSectionProps {
  show: ShowDraft;
  onUpdate: (patch: Partial<ShowDraft>) => void;
  /** Host-club picker, supplied by the step (which owns club state). */
  clubField: React.ReactNode;
  organizationDisabled?: boolean | undefined;
  organizationValue?: string | undefined;
  organizationHint?: string | undefined;
}

/* ------------------------------------------------------------------ */
/*  Basics — the "what is this show" group: name, organization,        */
/*  host club, location. The three fields a secretary always fills.    */
/* ------------------------------------------------------------------ */

export const BasicsSection: React.FC<BasicsSectionProps> = ({
  show,
  onUpdate,
  clubField,
  organizationDisabled = false,
  organizationValue,
  organizationHint,
}) => {
  const address = show.location || '';
  // Memoized on the coordinates: the locate's stale-result guard compares the
  // pin by identity, so a fresh object per render would drop every result.
  const pin = useMemo<VenuePinValue | null>(
    () =>
      show.latitude != null && show.longitude != null
        ? { lat: show.latitude, lng: show.longitude }
        : null,
    [show.latitude, show.longitude]
  );
  const setPin = useCallback(
    ({ lat, lng }: VenuePinValue) => onUpdate({ latitude: lat, longitude: lng }),
    [onUpdate]
  );
  const locator = useVenuePinLocator({ address, value: pin, onChange: setPin });
  const autoLocate = useVenueAutoLocate({ address, hasPin: pin !== null, locator });
  // MYK9-831: no location-to-timezone lookup exists in this codebase, so the
  // wizard asks directly rather than leaving trials.timezone at its
  // 'America/New_York' column default for every show outside Eastern.
  const timezoneValue = show.timezone || resolveBrowserTrialTimezone();
  const timezoneOptions = useMemo(() => buildTrialTimezoneOptions(timezoneValue), [timezoneValue]);
  const nameError = useFieldError(SHOW_FIELD.name);
  const organizationError = useFieldError(SHOW_FIELD.organization);
  const locationError = useFieldError(SHOW_FIELD.location);

  return (
    <div>
      <SectionHeading>Basics</SectionHeading>
      <RequiredLegend className="mb-3 text-xs text-muted-foreground" />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="show-name">
            Show Name
            <RequiredMark />
            <PremiumTag field="name" />
          </Label>
          <Input
            id={SHOW_FIELD.name}
            {...nameError.controlProps}
            value={show.name || ''}
            onChange={e => onUpdate({ name: e.target.value })}
            placeholder="Enter show name"
            className="border border-border bg-input rounded-md"
          />
          <FieldError field={SHOW_FIELD.name} />
          <PremiumSource field="name" />
        </div>

        <div className="space-y-2">
          <Label htmlFor="show-organization">
            Organization
            <RequiredMark />
            <PremiumOrganizationTag />
          </Label>
          <Select
            value={organizationValue ?? show.organization ?? ''}
            disabled={organizationDisabled}
            onValueChange={value => onUpdate({ organization: value })}
          >
            <SelectTrigger
              id={SHOW_FIELD.organization}
              className="bg-input"
              {...organizationError.controlProps}
            >
              <SelectValue placeholder="Select organization">
                {show.organization
                  ? ORGANIZATIONS.find(t => t.value === show.organization)?.label
                  : undefined}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {ORGANIZATIONS.map(org => (
                <SelectItem key={org.value} value={org.value}>
                  {org.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldError field={SHOW_FIELD.organization} />
          {organizationHint && (
            <p className="text-xs text-muted-foreground" data-testid="organization-guidance">
              {organizationHint}
            </p>
          )}
        </div>

        {clubField}

        <div className="space-y-2">
          <Label htmlFor="show-timezone">
            Timezone
            <RequiredMark />
          </Label>
          <Select value={timezoneValue} onValueChange={value => onUpdate({ timezone: value })}>
            <SelectTrigger id="show-timezone" className="bg-input">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {timezoneOptions.map(option => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            Governs entry deadlines and "today" for this show's trials.
          </p>
        </div>

        <PreviousVenuePicker
          clubId={show.clubId}
          currentLocation={address}
          onPick={venue => {
            onUpdate({
              location: venue.location,
              latitude: venue.latitude,
              longitude: venue.longitude,
            });
            locator.showExistingPin(
              venue.latitude !== null && venue.longitude !== null
                ? { lat: venue.latitude, lng: venue.longitude }
                : null
            );
          }}
        />

        <div className="space-y-2 md:col-span-2">
          <Label htmlFor="show-location">
            Location
            <RequiredMark />
            <PremiumTag field="location" />
          </Label>
          <VenueAddressAutocomplete
            id={SHOW_FIELD.location}
            {...locationError.controlProps}
            value={address}
            onChange={location =>
              onUpdate(invalidateVenuePinIfLocationChanged(show.location, { location }))
            }
            onSettledBlur={autoLocate}
            placeholder="Enter venue name and address"
            rows={3}
          />
          <FieldError field={SHOW_FIELD.location} />
          <PremiumSource field="location" />
        </div>

        <div className="md:col-span-2">
          <Suspense fallback={<Skeleton className="h-[280px] w-full rounded-lg" />}>
            <VenuePinMap address={address} value={pin} onChange={setPin} locator={locator} />
          </Suspense>
        </div>
      </div>
    </div>
  );
};
