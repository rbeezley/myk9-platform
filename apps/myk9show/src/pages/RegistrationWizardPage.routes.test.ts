import { describe, it, expect } from 'vitest';
import {
  buildAddAnotherEntrySearch,
  buildAddEntryForExhibitorPath,
  resolveRegistrationExit,
  resolveRegistrationExitPath,
  resolveRegistrationCompletionPath,
  STAFF_RECEIPT_DONE_LABEL,
} from './RegistrationWizardPage.routes';

describe('resolveRegistrationExit (UX walk 4.D — labels tell the truth)', () => {
  it('exhibitor self-service exits to the show page with an honest label', () => {
    const target = resolveRegistrationExit('show-1', {
      isLateEntryMode: false,
      isInsideSidebar: false,
    });
    expect(target).toEqual({ path: '/shows/show-1', label: 'Back to show' });
  });

  // MYK9-954: the late-entry door moved from Show Day's Tools to Entries.
  it('late entry exits to Entries, where it was started, and names it', () => {
    const target = resolveRegistrationExit('show-1', {
      isLateEntryMode: true,
      isInsideSidebar: true,
    });
    expect(target).toEqual({ path: '/shows/show-1/entries', label: 'Back to Entries' });
  });

  it('secretary "Add entries" falls back to history with a generic label', () => {
    // Origin varies within the secretary surface, so path is null (navigate(-1))
    // and the label stays honestly generic rather than claiming a destination.
    const target = resolveRegistrationExit('show-1', {
      isLateEntryMode: false,
      isInsideSidebar: true,
    });
    expect(target).toEqual({ path: null, label: 'Back' });
  });

  it('late entry wins over sidebar flag when both are set the other way', () => {
    // Late entry is the most specific mode; it takes precedence.
    const target = resolveRegistrationExit('show-1', {
      isLateEntryMode: true,
      isInsideSidebar: false,
    });
    expect(target.label).toBe('Back to Entries');
  });

  it('encodes the show id in the destination path', () => {
    const target = resolveRegistrationExit('a/b show', {
      isLateEntryMode: false,
      isInsideSidebar: false,
    });
    expect(target.path).toBe('/shows/a%2Fb%20show');
  });
});

describe('resolveRegistrationExitPath / CompletionPath', () => {
  it('exit path is null for non-late entry, Entries for late entry', () => {
    expect(resolveRegistrationExitPath('s1', false)).toBeNull();
    expect(resolveRegistrationExitPath('s1', true)).toBe('/shows/s1/entries');
  });

  it('completion lands on the show page normally, Entries for late entry', () => {
    expect(resolveRegistrationCompletionPath('s1', false)).toBe('/shows/s1');
    expect(resolveRegistrationCompletionPath('s1', true)).toBe('/shows/s1/entries');
  });

  it('completion returns secretary mail-in entries to Entry Management', () => {
    expect(resolveRegistrationCompletionPath('s1', false, true)).toBe('/shows/s1/entries');
  });
});

// Review of #2681: the late-entry receipt still said "Return to Show Desk"
// after its completion path moved to Entries. Staff receipts now all finish on
// Entries, so one label names that destination.
describe('staff receipt label', () => {
  it('names Entry Management, where both staff completions land', () => {
    expect(resolveRegistrationCompletionPath('s1', true)).toBe('/shows/s1/entries');
    expect(resolveRegistrationCompletionPath('s1', false, true)).toBe('/shows/s1/entries');
    expect(STAFF_RECEIPT_DONE_LABEL).toBe('Return to Entry Forms');
  });
});

// MYK9-1594: "Add entry for <exhibitor>" from an entry form opens the secretary wizard on that
// person and comes back to the same form.
describe('add entry for an exhibitor from their entry form', () => {
  const FORM = 'pi:abc 1';
  const path = buildAddEntryForExhibitorPath('s1', 'person-1', FORM);

  it('opens the secretary wizard naming the exhibitor and the form to return to', () => {
    const [pathname, query] = path.split('?');
    expect(pathname).toBe('/secretary/register/s1');
    const params = new URLSearchParams(query);
    expect(params.get('exhibitor')).toBe('person-1');
    expect(params.get('returnForm')).toBe(FORM);
  });

  it('returns to that form, addressed by the same registration key the page reads', () => {
    const completion = resolveRegistrationCompletionPath('s1', false, true, FORM);
    const [pathname, query] = completion.split('?');
    expect(pathname).toBe('/shows/s1/entries');
    expect(new URLSearchParams(query).get('registration')).toBe(FORM);
  });

  it('names the form on the exit control too', () => {
    const target = resolveRegistrationExit('s1', {
      isLateEntryMode: false,
      isInsideSidebar: true,
      returnFormKey: FORM,
    });
    expect(target.label).toBe('Back to entry form');
    expect(target.path).toBe(resolveRegistrationCompletionPath('s1', false, true, FORM));
  });

  it('is unchanged without a form to return to', () => {
    expect(resolveRegistrationCompletionPath('s1', false, true, null)).toBe('/shows/s1/entries');
    expect(resolveRegistrationCompletionPath('s1', false, false, FORM)).toBe('/shows/s1');
  });
});

describe('add another entry from the staff receipt (MYK9-1742)', () => {
  it('drops the last person and dog handoffs', () => {
    expect(buildAddAnotherEntrySearch('?exhibitor=p1&returnForm=r1&dogId=d1')).toBe(
      'start=new-exhibitor'
    );
  });

  it('keeps the show-desk late-entry mode', () => {
    expect(
      buildAddAnotherEntrySearch('source=show-desk&entryMode=late&exhibitor=p1&returnForm=r1')
    ).toBe('source=show-desk&entryMode=late&start=new-exhibitor');
  });

  it('opens the next form on a new person, once (MYK9-3326)', () => {
    expect(buildAddAnotherEntrySearch('start=new-exhibitor')).toBe('start=new-exhibitor');
  });
});
