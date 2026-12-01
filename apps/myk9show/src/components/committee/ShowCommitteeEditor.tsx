/**
 * One show's Event Committee (MYK9-2064). A show uses the club's committee until its secretary
 * changes it here; the show's own list then replaces the club's for this show only, and the
 * club's list is untouched. "Use the club's committee" drops the show's own list.
 *
 * MYK9-2642: every change here is a draft held by Edit Show. Nothing is written until Save
 * Changes (see savePersonnel), and Cancel leaves the committee as it was.
 */

import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { fetchShowCommittee } from '@/services/database/club-memberships/committee';
import { CommitteeList } from './CommitteeList';
import { COMMITTEE_QUERY_KEY, useCommittee } from './useCommittee';
import {
  CLUB_MEMBER_PREFIX,
  NEW_MEMBER_PREFIX,
  normalizeCommitteeDraft,
  type CommitteeDraft,
  type CommitteeDraftMember,
} from '@/components/panels/edit/personnelDraft';
import type { CommitteeMember, CommitteeTarget } from '@/types/committee-types';
import type { User } from '@/types/user-types';

interface ShowCommitteeEditorProps {
  showId: string;
  people: User[];
  /** The unsaved committee, or null when it is as the server has it. */
  draft: CommitteeDraft | null;
  onDraftChange: (draft: CommitteeDraft | null) => void;
  /** Why the committee did not save at the last Save Changes. */
  error?: string | undefined;
}

export function ShowCommitteeEditor({
  showId,
  people,
  draft,
  onDraftChange,
  error,
}: ShowCommitteeEditorProps) {
  const own = useCommittee({ kind: 'show', showId });
  const newMemberCounter = useRef(0);
  const [duplicateNote, setDuplicateNote] = useState<string | null>(null);

  // What the premium prints today: this show's own list, else the club's.
  const effective = useQuery({
    queryKey: [COMMITTEE_QUERY_KEY, 'effective', showId],
    // A failed read is an error here, never an empty list: null must not read as "none".
    queryFn: async () => {
      const names = await fetchShowCommittee(showId);
      if (!names) throw new Error('Could not read the committee');
      return names;
    },
  });

  if (own.isError) {
    return (
      <p role="status" className="text-sm text-warning">
        We couldn&apos;t load this show&apos;s committee.{' '}
        <button
          type="button"
          onClick={() => void own.refetch()}
          className="underline underline-offset-2"
        >
          Try again
        </button>
      </p>
    );
  }
  if (own.isLoading) {
    return <p className="text-sm text-muted-foreground">Loading the committee...</p>;
  }

  const serverIds = own.members.map(member => member.id);
  const serverHasOwnList = serverIds.length > 0;
  // The show's own list as it will be after Save.
  const list: CommitteeDraftMember[] =
    draft?.kind === 'own'
      ? draft.members
      : draft?.kind === 'club'
        ? []
        : own.members.map(({ id, name }) => ({ id, name }));
  const copiedFromClub = draft?.kind === 'own' && draft.copiedFromClub;

  const commit = (next: CommitteeDraft | null) =>
    onDraftChange(normalizeCommitteeDraft(next, serverIds));
  const commitList = (members: CommitteeDraftMember[]) =>
    // A copy of the club's list that was emptied again is no change at all.
    commit(
      members.length === 0 && copiedFromClub ? null : { kind: 'own', members, copiedFromClub }
    );

  const add = (target: CommitteeTarget) => {
    const name =
      'personId' in target
        ? (people
            .filter(person => person.id === target.personId)
            .map(person => `${person.firstName} ${person.lastName}`.trim())[0] ?? 'New member')
        : target.displayName.trim();
    // The database holds one row per person and per typed name on a show's committee, so a
    // second one would only fail at Save Changes with no hint which name clashed (PR #4662).
    const key = name.trim().toLowerCase();
    const serverPersonOf = new Map(own.members.map(member => [member.id, member.personId]));
    const already = list.some(
      member =>
        member.name.trim().toLowerCase() === key ||
        ('personId' in target &&
          ((member.target && 'personId' in member.target
            ? member.target.personId
            : serverPersonOf.get(member.id)) ?? null) === target.personId)
    );
    if (already) {
      setDuplicateNote(`${name} is already on this show's committee.`);
      return;
    }
    setDuplicateNote(null);
    newMemberCounter.current += 1;
    const member = { id: `${NEW_MEMBER_PREFIX}${newMemberCounter.current}`, name, target };
    commitList([...list, member]);
  };
  const remove = (memberId: string) => commitList(list.filter(member => member.id !== memberId));
  const move = (memberId: string, direction: 'up' | 'down') => {
    const index = list.findIndex(member => member.id === memberId);
    const swap = direction === 'up' ? index - 1 : index + 1;
    if (index < 0 || swap < 0 || swap >= list.length) return;
    const next = [...list];
    [next[index], next[swap]] = [next[swap]!, next[index]!];
    commitList(next);
  };
  const listMembers: CommitteeMember[] = list.map((member, index) => ({
    id: member.id,
    personId: null,
    name: member.name,
    sortOrder: index,
  }));
  const copyClubList = (names: string[]) =>
    commit({
      kind: 'own',
      copiedFromClub: true,
      members: names.map((name, index) => ({ id: `${CLUB_MEMBER_PREFIX}${index}`, name })),
    });

  // The show's own list is what makes it differ from the club: with none after Save,
  // get_show_committee falls back to the club's list, so that is what prints.
  const hasOwnList = list.length > 0;

  return (
    <section className="space-y-3" aria-labelledby="show-committee-heading">
      <div>
        <h3 id="show-committee-heading" className="text-sm font-medium text-foreground">
          Event Committee
        </h3>
        <p className="text-sm text-muted-foreground">
          {hasOwnList
            ? 'This show has its own committee. Changes here do not touch the club’s list.'
            : 'This show prints the club’s committee. Change it only if this show’s committee differs.'}
        </p>
      </div>
      {hasOwnList ? (
        <>
          <CommitteeList
            members={listMembers}
            people={people}
            onAdd={add}
            onRemove={remove}
            onMove={move}
            busy={false}
            emptyText="No committee members yet."
          />
          <Button type="button" variant="outline" onClick={() => commit({ kind: 'club' })}>
            Use the club&apos;s committee
          </Button>
        </>
      ) : serverHasOwnList ? (
        <>
          <p role="status" className="text-sm text-muted-foreground">
            When you save, this show prints the club&apos;s committee. Add a name to keep a
            committee of its own.
          </p>
          <CommitteeList
            members={[]}
            people={people}
            onAdd={add}
            onRemove={remove}
            onMove={move}
            busy={false}
            emptyText="No committee members yet."
          />
          <Button type="button" variant="outline" onClick={() => commit(null)}>
            Keep this show&apos;s own committee
          </Button>
        </>
      ) : effective.isError ? (
        <p role="status" className="text-sm text-warning">
          We couldn&apos;t load the club&apos;s committee. This isn&apos;t the same as the club
          having none.{' '}
          <button
            type="button"
            onClick={() => void effective.refetch()}
            className="underline underline-offset-2"
          >
            Try again
          </button>
        </p>
      ) : effective.isLoading || !effective.data ? (
        <p className="text-sm text-muted-foreground">Loading the club&apos;s committee...</p>
      ) : effective.data.length > 0 ? (
        <>
          <ul className="list-disc pl-5 text-sm text-foreground">
            {effective.data.map(name => (
              <li key={name}>{name}</li>
            ))}
          </ul>
          <Button type="button" variant="outline" onClick={() => copyClubList(effective.data)}>
            Change for this show
          </Button>
        </>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">The club lists no committee yet.</p>
          <CommitteeList
            members={[]}
            people={people}
            onAdd={add}
            onRemove={remove}
            onMove={move}
            busy={false}
            emptyText="Add names here to give this show its own committee."
          />
        </>
      )}
      {duplicateNote && (
        <p role="status" className="text-sm text-warning">
          {duplicateNote}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
