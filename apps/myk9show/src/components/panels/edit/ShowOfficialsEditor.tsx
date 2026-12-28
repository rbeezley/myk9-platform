import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Check, Loader2 } from 'lucide-react';
import { ShowCommitteeEditor } from '@/components/committee/ShowCommitteeEditor';
import { OfficialPicker } from '@/components/shows/wizard/steps/OfficialPicker';
import { fetchShowOfficials, useShowOfficials } from '@/hooks/queries/useShowOfficials';
import { useUserStore } from '@/store/userStore';
import {
  useCreateOfficialPerson,
  type NewOfficialPerson,
} from '@/components/shows/wizard/steps/useCreateOfficialPerson';
import { UserRole } from '@/types/auth-types';
import { OfficialMailingAddressField } from './OfficialMailingAddressField';
import { usePersonnelDraft } from './usePersonnelDraft';
import type { AddressRole, PersonnelRole } from './personnelDraft';
import { queryKeys } from '@/lib/queryClient';

interface ShowOfficialsEditorProps {
  showId: string;
}

const ROLE_LABELS: Record<PersonnelRole, string> = {
  chairman: 'Trial Chair',
  secretary: 'Trial Secretary',
  steward: 'Steward',
};

/**
 * The line under a picker: a pending pick says it waits for Save Changes (MYK9-2642), and a
 * failed one says why, where she was looking (MYK9-2470).
 */
function PickNote({ pending, error }: { pending: string | undefined; error: string | undefined }) {
  if (error) {
    return (
      <p role="alert" className="mt-1 text-xs text-destructive">
        {error}
      </p>
    );
  }
  if (!pending) return null;
  return (
    <p role="status" className="mt-1 flex items-start gap-1 text-xs text-muted-foreground">
      <Check className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{pending}</span>
    </p>
  );
}

export function ShowOfficialsEditor({ showId }: ShowOfficialsEditorProps) {
  const queryClient = useQueryClient();
  const { data: officials, isLoading } = useShowOfficials(showId);
  const { people, loadPeople, loadUsers } = useUserStore();
  const { draft, errors, setPick, setAddress, setCommittee } = usePersonnelDraft();
  // "Add new" selects a person the moment she is created, before `people` has her: keep the
  // name she typed so the pending note can still say who it is.
  const createdNames = useRef(new Map<string, string>());
  // MYK9-2493: the wizard's "Add new", so the required phone is saved and an email already on
  // file reuses that person. Creating the person is not an assignment: it happens at once.
  const createOfficialPerson = useCreateOfficialPerson();

  useEffect(() => {
    if (people.length === 0) loadPeople();
  }, [people.length, loadPeople]);

  const serverHolder = {
    chairman: officials?.chairmen[0],
    secretary: officials?.secretaries[0],
    steward: officials?.stewards[0],
  };

  // MYK9-2642: a pick is a draft until Save Changes; picking the person the server already has
  // puts the role back to unchanged.
  const handleSelect = (role: PersonnelRole, personId: string) => {
    if (serverHolder[role]?.personId === personId && officials) {
      const onlyHolder =
        (role === 'chairman'
          ? officials.chairmen
          : role === 'secretary'
            ? officials.secretaries
            : officials.stewards
        ).length === 1;
      if (onlyHolder) {
        setPick(role, null);
        return;
      }
    }
    const picked = people.find(person => person.id === personId);
    const name = picked
      ? `${picked.firstName} ${picked.lastName}`.trim()
      : (createdNames.current.get(personId) ?? 'The new person');
    setPick(role, { personId, name });
  };

  const handleCreatePerson = async (
    data: NewOfficialPerson,
    options?: { excludePersonIds?: string[] },
    otherRole?: 'chairmen' | 'secretaries'
  ): Promise<string> => {
    // The other role's holders are re-read before a matched person's phone is updated: the
    // server's list alone decides, and the picker's cache is brought up to it.
    let excludePersonIds = options?.excludePersonIds ?? [];
    if (otherRole) {
      const fresh = await fetchShowOfficials(showId);
      queryClient.setQueryData(queryKeys.showOfficials(showId), fresh);
      excludePersonIds = fresh[otherRole].map(holder => holder.personId);
      const otherPick = draft.picks[otherRole === 'secretaries' ? 'secretary' : 'chairman'];
      if (otherPick) excludePersonIds = [...excludePersonIds, otherPick.personId];
    }
    const id = await createOfficialPerson(data, { excludePersonIds });
    createdNames.current.set(id, `${data.firstName} ${data.lastName}`.trim());
    return id;
  };

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading officials…
      </div>
    );
  }

  const selected = (role: PersonnelRole) =>
    draft.picks[role]?.personId ?? serverHolder[role]?.personId;
  const pendingText = (role: PersonnelRole) => {
    const pick = draft.picks[role];
    return pick ? `${pick.name} will be ${ROLE_LABELS[role]} when you save.` : undefined;
  };
  // The people already holding the other role: a pick for it replaces the server's holders.
  const holdersOf = (role: 'chairman' | 'secretary') => {
    const pick = draft.picks[role];
    if (pick) return [pick.personId];
    return (
      (role === 'chairman' ? officials?.chairmen : officials?.secretaries)?.map(o => o.personId) ??
      []
    );
  };

  const addressField = (role: AddressRole) => {
    const pick = draft.picks[role];
    const server = serverHolder[role];
    const personId = pick?.personId ?? server?.personId;
    if (!personId) return null;
    // A replaced official starts a new, empty field: the address is the person's on this show.
    const saved = pick ? '' : (server?.mailingAddress ?? '');
    return (
      <OfficialMailingAddressField
        key={`${role}-${personId}`}
        role={role}
        roleLabel={ROLE_LABELS[role]}
        value={draft.addresses[role] ?? saved}
        error={errors[role === 'chairman' ? 'chairmanAddress' : 'secretaryAddress']}
        onChange={text =>
          setAddress(role, text === saved ? null : text, pick ? undefined : server?.personId)
        }
      />
    );
  };

  const chairAddress = addressField('chairman');
  const secretaryAddress = addressField('secretary');

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Changes to officials and the committee are saved when you press Save Changes. Picking a new
        Trial Chair or Trial Secretary replaces the current one.
      </p>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <OfficialPicker
            label="Trial Chair"
            required
            selectedPersonId={selected('chairman')}
            people={people}
            suggestedRoles={[UserRole.CHAIRMAN, UserRole.CLUB_ADMIN]}
            excludePersonIds={holdersOf('secretary')}
            excludedRoleLabel="Trial Secretary"
            onOpen={() => void loadUsers()}
            onSelect={id => handleSelect('chairman', id)}
            onCreatePerson={(data, options) => handleCreatePerson(data, options, 'secretaries')}
          />
          <PickNote pending={pendingText('chairman')} error={errors.chairman} />
        </div>
        <div>
          <OfficialPicker
            label="Trial Secretary"
            required
            selectedPersonId={selected('secretary')}
            people={people}
            suggestedRoles={[UserRole.SECRETARY]}
            excludePersonIds={holdersOf('chairman')}
            excludedRoleLabel="Trial Chair"
            onOpen={() => void loadUsers()}
            onSelect={id => handleSelect('secretary', id)}
            onCreatePerson={(data, options) => handleCreatePerson(data, options, 'chairmen')}
          />
          <PickNote pending={pendingText('secretary')} error={errors.secretary} />
        </div>
        <div>
          <OfficialPicker
            label="Steward"
            selectedPersonId={selected('steward')}
            people={people}
            suggestedRoles={[UserRole.STEWARD]}
            onOpen={() => void loadUsers()}
            onSelect={id => handleSelect('steward', id)}
            onCreatePerson={handleCreatePerson}
          />
          <PickNote pending={pendingText('steward')} error={errors.steward} />
        </div>
      </div>

      {(chairAddress || secretaryAddress) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {chairAddress}
          {secretaryAddress}
        </div>
      )}

      <ShowCommitteeEditor
        showId={showId}
        people={people}
        draft={draft.committee}
        onDraftChange={setCommittee}
        error={errors.committee}
      />
    </div>
  );
}
