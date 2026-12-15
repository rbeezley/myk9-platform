import { useMemo } from 'react';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useShowStore } from '@/store/showStore';
import { getPreviousVenues, venueLabel, type PreviousVenue } from './previousVenues';

interface PreviousVenuePickerProps {
  clubId: string | undefined;
  currentLocation: string;
  onPick: (venue: PreviousVenue) => void;
}

/** MYK9-3066: reuse a venue the host club has already used (address and map pin). */
export function PreviousVenuePicker({ clubId, currentLocation, onPick }: PreviousVenuePickerProps) {
  const shows = useShowStore(state => state.shows);
  const venues = useMemo(() => getPreviousVenues(shows, clubId), [shows, clubId]);
  if (venues.length === 0) return null;
  const selected = venues.find(v => v.location === currentLocation.trim());

  return (
    <div className="space-y-2 md:col-span-2" data-testid="previous-venue-picker">
      <Label htmlFor="previous-venue">Use a venue this club has used before</Label>
      <Select
        value={selected?.location ?? ''}
        onValueChange={value => {
          const venue = venues.find(v => v.location === value);
          if (venue) onPick(venue);
        }}
      >
        <SelectTrigger id="previous-venue" className="bg-input">
          <SelectValue placeholder="Pick a previous venue">
            {selected ? venueLabel(selected.location) : undefined}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          {venues.map(venue => (
            <SelectItem key={venue.location} value={venue.location}>
              {venueLabel(venue.location)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
