/**
 * One search rule for the club people pickers (Add Member, Assign Officer, Appoint
 * Secretary).
 *
 * The pickers search the platform-wide people directory. A club admin may already read
 * every name and email there (MYK9-664), so this changes nothing about who can read what;
 * it changes how the pickers present it. Opening a picker used to show the first 20 people
 * in the system, which invites browsing; now nobody is listed until the admin types at
 * least two characters (MYK9-1983).
 *
 * Once a search is entered the list is capped, and the cap is admitted out loud: on a
 * platform-wide directory, a silent cap made "not in the list" indistinguishable from
 * "does not exist" (#1708).
 */

export const PEOPLE_PICKER_MIN_SEARCH_LENGTH = 2;
export const PEOPLE_PICKER_RESULT_CAP = 20;
export const PEOPLE_PICKER_PROMPT = 'Type a name, email or phone to find someone.';
export const PEOPLE_PICKER_NO_MATCHES = 'No people found';

export interface PeoplePickerCandidate {
  firstName: string;
  lastName: string;
  email?: string | undefined;
  phone?: string | undefined;
}

const digitsOf = (value: string) => value.replace(/\D/g, '');

/** "Carter, Ann": the order the lists sort in, so a person is easy to find by last name. */
export function formatPersonLastFirst(person: { firstName: string; lastName: string }): string {
  const first = person.firstName.trim();
  const last = person.lastName.trim();
  return first && last ? `${last}, ${first}` : last || first;
}

const compareText = (a: string, b: string) =>
  a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });

/** Last name, then first name, ignoring case ("marye boyce" sorts with B). */
export function comparePeopleLastFirst(
  a: { firstName: string; lastName: string },
  b: { firstName: string; lastName: string }
): number {
  return (
    compareText(a.lastName.trim(), b.lastName.trim()) ||
    compareText(a.firstName.trim(), b.firstName.trim())
  );
}

/** Whether a search (any case) names this person by name, email or phone. */
export function personMatches(search: string, p: PeoplePickerCandidate): boolean {
  const query = search.trim().toLowerCase();
  // A phone matches on its digits, so "555-0142" finds "(555) 0142", but only from three digits
  // on: two typed digits would match half the directory.
  const queryDigits = digitsOf(query);
  return (
    `${p.firstName} ${p.lastName}`.toLowerCase().includes(query) ||
    `${p.lastName}, ${p.firstName}`.toLowerCase().includes(query) ||
    !!p.email?.toLowerCase().includes(query) ||
    (queryDigits.length >= 3 && digitsOf(p.phone ?? '').includes(queryDigits))
  );
}

const NO_MATCH_HELP =
  'Check the email on their myK9Show account and refresh the page. If they are still missing, ask them to sign up.';
const NOT_LOADED_HELP =
  'The people list is not fully loaded, so they may still have an account. Wait a moment, and if they are still missing, refresh the page.';

/**
 * The empty-list message; a search that found nobody also says what to do next. Only a fully
 * loaded directory can lead to signing up, and it may predate a new account, so refresh first.
 */
export function noResultsMessage(hint: string | null, directoryReady: boolean) {
  if (hint !== PEOPLE_PICKER_NO_MATCHES) return hint;
  return `${hint}. ${directoryReady ? NO_MATCH_HELP : NOT_LOADED_HELP}`;
}

const wordsOf = (value: string) =>
  value
    .toLowerCase()
    .split(/[\s,]+/)
    .filter(Boolean);

/**
 * Whether a search names someone who already holds the role being added. The role record (read
 * fresh, one name string) and the saved directory record are matched separately: merging them
 * means guessing where a surname starts and which copy is current.
 */
export function namesCurrentHolder(
  search: string,
  holder: { personName?: string | null | undefined; personEmail?: string | null | undefined },
  listed: PeoplePickerCandidate | undefined
) {
  if (search.trim().length < PEOPLE_PICKER_MIN_SEARCH_LENGTH) return false;
  const record = `${holder.personName ?? ''} ${holder.personEmail ?? ''}`.toLowerCase();
  return (
    wordsOf(search).every(word => record.includes(word)) ||
    (!!listed && personMatches(search, listed))
  );
}

export interface PeoplePickerResult<T> {
  /** The people to list, already capped. Empty until a search is long enough. */
  people: T[];
  /**
   * What to tell the admin. With no people it is the whole message (type to search, or
   * no matches); with people it is the truncation line, or null when nothing is hidden.
   */
  hint: string | null;
}

export function filterPeoplePicker<T extends PeoplePickerCandidate>(
  search: string,
  candidates: readonly T[]
): PeoplePickerResult<T> {
  const query = search.trim().toLowerCase();
  if (query.length < PEOPLE_PICKER_MIN_SEARCH_LENGTH) {
    return { people: [], hint: PEOPLE_PICKER_PROMPT };
  }

  const matches = candidates.filter(p => personMatches(query, p)).sort(comparePeopleLastFirst);
  if (matches.length === 0) return { people: [], hint: PEOPLE_PICKER_NO_MATCHES };

  const hint =
    matches.length > PEOPLE_PICKER_RESULT_CAP
      ? `Showing the first ${PEOPLE_PICKER_RESULT_CAP} of ${matches.length}. Keep typing to narrow the list.`
      : null;
  return { people: matches.slice(0, PEOPLE_PICKER_RESULT_CAP), hint };
}
