import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  useClubVenueProfiles,
  useCreateVenueProfile,
  useDeleteVenueProfile,
  useUpdateVenueProfile,
} from '@/hooks/queries/useClubVenueProfiles';
import type { ClubVenueProfile } from '@/types/premium-types';
import { useReportDirty } from '@/hooks/useReportDirty';
import { ContactListEditor } from './ContactListEditor';
import { cleanContacts, venueDraftProblem } from './venueContacts';

type Draft = Omit<ClubVenueProfile, 'id' | 'createdAt' | 'updatedAt'>;

const blankDraft = (clubId: string): Draft => ({
  clubId,
  venueName: '',
  vetClinicName: null,
  vetClinicAddress: null,
  vetClinicPhone: null,
  emergencyLine: null,
  hospitals: [],
  accommodations: [],
  campgrounds: [],
  restaurants: [],
  directions: null,
});

const orNull = (value: string): string | null => (value.trim() === '' ? null : value.trim());

interface Props {
  clubId: string;
  onDirtyChange?: ((dirty: boolean) => void) | undefined;
}

/**
 * MYK9-3128: the club's saved facts about each venue (vet, hospitals, hotels, campgrounds, places to eat, directions).
 * A show's premium reads the profile whose name matches the show's venue name, so moving a show to another
 * venue changes what the premium prints without touching the club template.
 */
export function VenueProfilesSection({ clubId, onDirtyChange }: Props) {
  const { data: profiles = [], isLoading, isError } = useClubVenueProfiles(clubId);
  const createMutation = useCreateVenueProfile(clubId);
  const updateMutation = useUpdateVenueProfile(clubId);
  const deleteMutation = useDeleteVenueProfile(clubId);

  const [editing, setEditing] = useState<ClubVenueProfile | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState<Draft>(blankDraft(clubId));
  const [opened, setOpened] = useState<Draft>(form);

  const open = editing !== null || creating;
  // While dirty, New and Edit hold still: either one would replace what was typed.
  const dirty = open && JSON.stringify(form) !== JSON.stringify(opened);
  useReportDirty(dirty, onDirtyChange);
  const failed = createMutation.isError || updateMutation.isError;
  // A save in flight owns the form: nothing else may open or change until it finishes, so its completion
  // can never close a newer draft.
  const saving = createMutation.isPending || updateMutation.isPending;
  const [problem, setProblem] = useState<string | null>(null);

  function openCreate() {
    setProblem(null);
    const draft = blankDraft(clubId);
    setForm(draft);
    setOpened(draft);
    setEditing(null);
    setCreating(true);
  }

  function openEdit(profile: ClubVenueProfile) {
    setProblem(null);
    const draft: Draft = {
      clubId: profile.clubId,
      venueName: profile.venueName,
      vetClinicName: profile.vetClinicName,
      vetClinicAddress: profile.vetClinicAddress,
      vetClinicPhone: profile.vetClinicPhone,
      emergencyLine: profile.emergencyLine,
      hospitals: profile.hospitals,
      accommodations: profile.accommodations,
      campgrounds: profile.campgrounds,
      restaurants: profile.restaurants,
      directions: profile.directions,
    };
    setForm(draft);
    setOpened(draft);
    setEditing(profile);
    setCreating(false);
  }

  async function save() {
    const payload: Draft = {
      ...form,
      venueName: form.venueName.trim(),
      vetClinicName: orNull(form.vetClinicName ?? ''),
      vetClinicAddress: orNull(form.vetClinicAddress ?? ''),
      vetClinicPhone: orNull(form.vetClinicPhone ?? ''),
      emergencyLine: orNull(form.emergencyLine ?? ''),
      directions: orNull(form.directions ?? ''),
      hospitals: cleanContacts(form.hospitals),
      accommodations: cleanContacts(form.accommodations),
      campgrounds: cleanContacts(form.campgrounds),
      restaurants: cleanContacts(form.restaurants),
    };
    const tooLong = venueDraftProblem(payload);
    setProblem(tooLong);
    if (tooLong) return;
    try {
      if (editing) {
        await updateMutation.mutateAsync({ id: editing.id, updates: payload });
        setEditing(null);
      } else {
        await createMutation.mutateAsync(payload);
        setCreating(false);
      }
    } catch {
      // the failure shows below through the mutation state
    }
  }

  function field(key: keyof Draft, value: string) {
    // Keep what was typed (spaces and line breaks included); it is tidied when saved.
    setForm(f => ({ ...f, [key]: value }));
  }

  if (isLoading) return <p className="text-sm text-muted-foreground p-4">Loading venues…</p>;

  return (
    <section className="space-y-4 p-4" aria-label="Venues">
      <div className="flex justify-between items-center">
        <h3 className="font-semibold text-sm">Venues</h3>
        <Button size="sm" variant="outline" disabled={saving || dirty} onClick={openCreate}>
          <Plus className="w-3 h-3 mr-1" /> New Venue
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        What depends on where a trial is held. A show&apos;s premium uses the venue whose name
        matches the show&apos;s Location (set under Edit show), so moving a show changes the vet and
        hotels it prints once the premium is regenerated.
      </p>

      {isError && (
        <p role="alert" className="text-xs text-destructive">
          Could not load the venues. Restart the app before adding one, so a venue is not entered
          twice.
        </p>
      )}
      {deleteMutation.isError && (
        <p role="alert" className="text-xs text-destructive">
          Could not delete the venue. Try again.
        </p>
      )}

      {profiles.length === 0 && !open && !isError && (
        <p className="text-xs text-muted-foreground">
          No venues yet. Until you add one, a premium prints the vet and hotels from the template.
        </p>
      )}

      {profiles.map(profile => (
        <div key={profile.id} className="border rounded-md p-3 flex items-center gap-2">
          <span className="font-medium text-sm flex-1 min-w-0 break-words">
            {profile.venueName}
          </span>
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Edit venue ${profile.venueName}`}
            disabled={saving || dirty}
            onClick={() => openEdit(profile)}
          >
            Edit
          </Button>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Delete venue ${profile.venueName}`}
                disabled={deleteMutation.isPending || saving}
              >
                <Trash2 className="w-3 h-3" />
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete venue?</AlertDialogTitle>
                <AlertDialogDescription>
                  This will permanently delete &quot;{profile.venueName}&quot; and its vet, hotels
                  and directions. Premiums not yet regenerated fall back to the template. This
                  action cannot be undone.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={() => deleteMutation.mutate(profile.id)}>
                  Delete
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      ))}

      {open && (
        <fieldset disabled={saving} className="border rounded-md p-4 space-y-3">
          <div className="space-y-1">
            <Label htmlFor="venue-name" className="text-xs">
              Venue name
            </Label>
            <Input
              id="venue-name"
              placeholder="As entered on the show, for example Heartland Park"
              value={form.venueName}
              onChange={e => setForm(f => ({ ...f, venueName: e.target.value }))}
            />
          </div>
          <fieldset className="space-y-2">
            <legend className="text-xs font-medium">Show veterinarian</legend>
            <Input
              aria-label="Vet clinic name"
              placeholder="Clinic name"
              value={form.vetClinicName ?? ''}
              onChange={e => field('vetClinicName', e.target.value)}
            />
            <Input
              aria-label="Vet clinic address"
              placeholder="Address"
              value={form.vetClinicAddress ?? ''}
              onChange={e => field('vetClinicAddress', e.target.value)}
            />
            <Input
              aria-label="Vet clinic phone"
              type="tel"
              placeholder="Phone"
              value={form.vetClinicPhone ?? ''}
              onChange={e => field('vetClinicPhone', e.target.value)}
            />
          </fieldset>
          <div className="space-y-1">
            <Label htmlFor="venue-emergency" className="text-xs">
              Emergency line
            </Label>
            <Input
              id="venue-emergency"
              type="tel"
              value={form.emergencyLine ?? ''}
              onChange={e => field('emergencyLine', e.target.value)}
            />
          </div>
          <ContactListEditor
            noun="Hospital"
            heading="Hospitals and after-hours clinics"
            items={form.hospitals}
            onChange={hospitals => setForm(f => ({ ...f, hospitals }))}
          />
          <ContactListEditor
            noun="Hotel"
            heading="Hotels that take dogs"
            items={form.accommodations}
            onChange={accommodations => setForm(f => ({ ...f, accommodations }))}
          />
          <ContactListEditor
            noun="Campground"
            heading="Campgrounds"
            items={form.campgrounds}
            onChange={campgrounds => setForm(f => ({ ...f, campgrounds }))}
          />
          <ContactListEditor
            noun="Place to eat"
            heading="Places to eat"
            items={form.restaurants}
            onChange={restaurants => setForm(f => ({ ...f, restaurants }))}
          />
          <div className="space-y-1">
            <Label htmlFor="venue-directions" className="text-xs">
              Directions
            </Label>
            <Textarea
              id="venue-directions"
              rows={3}
              value={form.directions ?? ''}
              onChange={e => field('directions', e.target.value)}
            />
          </div>
          {problem && (
            <p role="alert" className="text-xs text-destructive">
              {problem}
            </p>
          )}
          {failed && !problem && (
            <p role="alert" className="text-xs text-destructive">
              Could not save this venue. A venue with the same name may already exist.
            </p>
          )}
          <div className="flex gap-2 justify-end">
            <Button
              variant="ghost"
              onClick={() => {
                setProblem(null);
                setEditing(null);
                setCreating(false);
              }}
            >
              Cancel
            </Button>
            <Button
              onClick={save}
              disabled={
                form.venueName.trim() === '' || createMutation.isPending || updateMutation.isPending
              }
            >
              Save venue
            </Button>
          </div>
        </fieldset>
      )}
    </section>
  );
}
