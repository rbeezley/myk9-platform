/**
 * The one type-to-search person picker for data entry (MYK9-2647). It reuses the club pickers'
 * search rule (`filterPeoplePicker`): at least two characters, name, email or phone, the list
 * capped and sorted by last then first name, and each person shown as "Last, First" so the
 * order is visible. It searches the people this device holds and, online, asks the server too;
 * when that cannot be done it says the list may be incomplete.
 */
import { useMemo, useState } from 'react';
import { AlertCircle, Loader2, Search, User as UserIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { FormFieldInputProps } from '@/hooks/useFormValidation';
import { usePersonSearch } from '@/hooks/usePersonSearch';
import { useUserStore } from '@/store/userStore';
import { filterPeoplePicker, formatPersonLastFirst } from '@/pages/club-admin/peoplePickerFilter';
import type { User } from '@/types/user-types';

export const PERSON_LIST_MAY_BE_INCOMPLETE =
  'The list may be incomplete. Only people saved on this device could be searched.';
export const PERSON_SEARCH_FAILED =
  "Couldn't search everyone just now. The list may be incomplete.";

interface PersonPickerProps {
  /** The element id of the control, so a failed save can focus it. */
  id: string;
  /** The chosen person's id, or '' for nobody. */
  value: string;
  onChange: (personId: string) => void;
  placeholder?: string;
  disabled?: boolean;
  /** Passed through to the control (aria-invalid and the like). */
  controlProps?: Partial<FormFieldInputProps>;
  /** A person never offered, such as the record being merged into (MYK9-2884). */
  excludeId?: string;
  /** What the chosen person is, for the Change button's name. Defaults to "owner". */
  noun?: string;
}

export function PersonPicker({
  id,
  value,
  onChange,
  placeholder = 'Search by name, email or phone',
  disabled = false,
  controlProps,
  excludeId,
  noun = 'owner',
}: PersonPickerProps) {
  const localPeople = useUserStore(state => state.people);
  const directoryIncomplete = useUserStore(state => state.directoryIncomplete);
  const isLoading = useUserStore(state => state.isLoading && state.people.length === 0);
  const [search, setSearch] = useState('');
  const [changing, setChanging] = useState(false);
  // The picked person, kept so a server-only result still has a name after the list closes.
  const [picked, setPicked] = useState<User | null>(null);

  const found = usePersonSearch(search, localPeople, directoryIncomplete);
  const picker = useMemo(
    () =>
      filterPeoplePicker(
        search,
        excludeId ? found.people.filter(p => p.id !== excludeId) : found.people
      ),
    [search, found.people, excludeId]
  );

  const selected =
    (value && (localPeople.find(p => p.id === value) ?? (picked?.id === value ? picked : null))) ||
    null;
  const showSearch = !value || changing;

  const choose = (person: User) => {
    setPicked(person);
    onChange(person.id);
    setSearch('');
    setChanging(false);
  };

  if (!showSearch) {
    return (
      <div className="flex items-center gap-3 rounded-md border border-input bg-background px-3 py-2">
        <UserIcon className="h-4 w-4 shrink-0 text-primary" aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="font-medium">
            {selected ? formatPersonLastFirst(selected) : `Selected ${noun}`}
          </div>
          {selected?.email && <div className="text-xs text-muted-foreground">{selected.email}</div>}
        </div>
        <Button
          id={id}
          type="button"
          size="sm"
          variant="outline"
          className="min-h-11"
          disabled={disabled}
          aria-label={`Change ${noun}`}
          onClick={() => setChanging(true)}
          {...controlProps}
        >
          Change
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search
          className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          id={id}
          type="search"
          role="combobox"
          aria-expanded={picker.people.length > 0}
          aria-controls={`${id}-results`}
          autoComplete="off"
          placeholder={isLoading ? 'Loading people…' : placeholder}
          value={search}
          disabled={disabled}
          onChange={e => setSearch(e.target.value)}
          className="pl-9"
          {...controlProps}
        />
        {found.isSearching && (
          <Loader2
            className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground"
            aria-label="Searching"
          />
        )}
      </div>
      <ul
        id={`${id}-results`}
        role="listbox"
        aria-label="People"
        className="max-h-60 overflow-y-auto rounded-lg border border-border"
      >
        {picker.people.length === 0 ? (
          <li role="presentation" className="p-3 text-center text-sm text-muted-foreground">
            {picker.hint}
          </li>
        ) : (
          picker.people.map(person => (
            <li key={person.id} role="presentation">
              <button
                type="button"
                role="option"
                aria-selected={person.id === value}
                onClick={() => choose(person)}
                className="min-h-11 w-full px-3 py-2 text-left text-sm transition-colors hover:bg-muted"
              >
                <span className="font-medium">{formatPersonLastFirst(person)}</span>
                {person.email && (
                  <span className="ml-2 text-xs text-muted-foreground">{person.email}</span>
                )}
              </button>
            </li>
          ))
        )}
      </ul>
      {picker.people.length > 0 && picker.hint && (
        <p className="text-sm text-muted-foreground">{picker.hint}</p>
      )}
      {found.incomplete && (
        <p role="status" className="flex items-start gap-2 text-sm text-amber-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {found.serverFailed ? PERSON_SEARCH_FAILED : PERSON_LIST_MAY_BE_INCOMPLETE}
        </p>
      )}
      {value && changing && (
        <Button type="button" variant="link" size="sm" onClick={() => setChanging(false)}>
          Keep {selected ? formatPersonLastFirst(selected) : 'current owner'}
        </Button>
      )}
    </div>
  );
}
