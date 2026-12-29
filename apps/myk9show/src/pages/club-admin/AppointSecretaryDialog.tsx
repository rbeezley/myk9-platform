/**
 * The "Appoint show secretary" dialog (MYK9-2364): reached from the Members list's header Add menu.
 *
 * INTENT: a club admin should be able to appoint anyone with a myK9Show account, member or not.
 * Appointment stopped requiring membership (20260830210000), so the picker is deliberately NOT
 * filtered to the roster: the people most likely to be appointed are the ones with no membership
 * row. Revoking, and the warnings about the last secretary, live in the row menu and above the list.
 *
 * INTENT: searching for a current secretary must find them and say so (MYK9-3741). Hiding them read
 * as "they have no account", and an admin would ask them to register again.
 */

import React, { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FormField } from '@/components/common/FormField';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { KeyRound, Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { User } from '@/types/user-types';
import type { ClubShowManager } from '@/services/database/club-memberships';
import {
  filterPeoplePicker,
  formatPersonLastFirst,
  PEOPLE_PICKER_NO_MATCHES,
  type PeoplePickerCandidate,
} from './peoplePickerFilter';

const NO_MATCH_HELP = 'Check the email on their myK9Show account, or ask them to sign up first.';

/** The appointment list holds one name string; the picker matches and sorts on two parts. */
function splitName(name: string) {
  const words = name.trim().split(/\s+/);
  const lastName = words.pop() ?? '';
  return { firstName: words.join(' '), lastName };
}

interface AppointDialogProps {
  open: boolean;
  onClose: () => void;
  onAppoint: (personId: string) => void;
  people: User[];
  appointed: ClubShowManager[];
  isSaving: boolean;
}

export const AppointSecretaryDialog: React.FC<AppointDialogProps> = ({
  open,
  onClose,
  onAppoint,
  people,
  appointed,
  isSaving,
}) => {
  const [search, setSearch] = useState('');
  const [selectedPersonId, setSelectedPersonId] = useState('');

  const appointedIds = useMemo(() => new Set(appointed.map(m => m.personId)), [appointed]);

  // Deliberately NOT filtered to club members. That filter is the bug this tab exists
  // to fix: the people most likely to be appointed are the ones with no membership.
  // Current secretaries stay searchable (shown, not selectable), including any the directory
  // does not hold.
  const candidates = useMemo<(PeoplePickerCandidate & { id: string })[]>(() => {
    const byId = new Map<string, PeoplePickerCandidate & { id: string }>(
      people.map(p => [p.id, p])
    );
    for (const m of appointed) {
      const listed = byId.get(m.personId);
      // The appointment list is read fresh, so its email wins over the saved directory's.
      byId.set(m.personId, {
        id: m.personId,
        ...(listed ?? splitName(m.personName ?? '')),
        email: m.personEmail ?? listed?.email,
        phone: listed?.phone,
      });
    }
    return [...byId.values()];
  }, [people, appointed]);
  const picker = useMemo(() => filterPeoplePicker(search, candidates), [candidates, search]);

  // Only a person still in the eligible results can be appointed: a new search can hide the pick.
  const eligibleSelectedId = picker.people.some(
    p => p.id === selectedPersonId && !appointedIds.has(p.id)
  )
    ? selectedPersonId
    : '';

  const reset = () => {
    setSelectedPersonId('');
    setSearch('');
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={next => !next && handleClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md">
        <div className="flex items-center gap-3 pb-2">
          <div className="p-2 bg-primary/10 rounded-lg">
            <KeyRound className="h-4 w-4 text-primary" />
          </div>
          <DialogTitle className="text-lg font-semibold text-foreground">
            Appoint show secretary
          </DialogTitle>
        </div>
        <div className="space-y-4 pt-2">
          <p className="text-sm text-muted-foreground">
            They will be able to create and run any of this club&apos;s shows. Club membership is
            not required.
          </p>
          <FormField label="Person" fieldId="secretary-search">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                id="secretary-search"
                placeholder="Search by name or email..."
                value={search}
                onChange={e => {
                  setSearch(e.target.value);
                  setSelectedPersonId('');
                }}
                className="pl-9 border-border"
              />
            </div>
            <div className="max-h-40 overflow-y-auto rounded-lg border border-border bg-[color:var(--chip-stone-bg)]">
              {picker.people.length === 0 ? (
                <p className="p-3 text-sm text-muted-foreground text-center">
                  {picker.hint === PEOPLE_PICKER_NO_MATCHES
                    ? `${PEOPLE_PICKER_NO_MATCHES}. ${NO_MATCH_HELP}`
                    : picker.hint}
                </p>
              ) : (
                picker.people.map(person => {
                  const isAppointed = appointedIds.has(person.id);
                  return (
                    <button
                      key={person.id}
                      type="button"
                      disabled={isAppointed}
                      onClick={() => setSelectedPersonId(person.id)}
                      className={cn(
                        'w-full text-left px-3 py-2 text-sm min-h-11 transition-colors',
                        isAppointed
                          ? 'text-muted-foreground cursor-default'
                          : eligibleSelectedId === person.id
                            ? 'bg-primary/10 text-primary'
                            : 'hover:bg-card text-foreground'
                      )}
                    >
                      <span className="font-medium">{formatPersonLastFirst(person)}</span>
                      {person.email && (
                        <span className="text-muted-foreground ml-2 break-all">{person.email}</span>
                      )}
                      {isAppointed && <span className="block">Already a show secretary</span>}
                    </button>
                  );
                })
              )}
            </div>
            {picker.people.length > 0 && picker.hint && (
              <p className="mt-1 text-sm text-muted-foreground">{picker.hint}</p>
            )}
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={handleClose} className="border-border">
              Cancel
            </Button>
            <Button
              onClick={() => eligibleSelectedId && onAppoint(eligibleSelectedId)}
              disabled={!eligibleSelectedId || isSaving}
            >
              {isSaving ? 'Appointing...' : 'Appoint'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
