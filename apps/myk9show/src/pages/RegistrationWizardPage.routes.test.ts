import { describe, it, expect } from 'vitest';
import {
  buildAddAnotherEntrySearch,
  buildAddEntryForExhibitorPath,
  resolveRegistrationExit,
  resolveRegistrationCompletionPath,
  STAFF_RECEIPT_DONE_LABEL,
} from './RegistrationWizardPage.routes';

describe('resolveRegistrationExit (UX walk 4.D — labels tell the truth)', () => {
  it('exhibitor self-service exits to the show page with an honest label', () => {
    const target = resolveRegistrationExit('show-1', {
      isInsideSidebar: false,
    });
    expect(target).toEqual({ path: '/shows/show-1', label: 'Back to show' });
  });

  it('secretary "Add entries" falls back to history with a generic label', () => {
    // Origin varies within the secretary surface, so path is null (navigate(-1))
    // and the label stays honestly generic rather than claiming a destination.
    const target = resolveRegistrationExit('show-1', {
      isInsideSidebar: true,
    });
    expect(target).toEqual({ path: null, label: 'Back' });
  });

  it('encodes the show id in the destination path', () => {
    const target = resolveRegistrationExit('a/b show', {
      isInsideSidebar: false,
    });
    expect(target.path).toBe('/shows/a%2Fb%20show');
  });
});

describe('resolveRegistrationCompletionPath', () => {
  it('completion lands on the show page for an exhibitor', () => {
    expect(resolveRegistrationCompletionPath('s1', false)).toBe('/shows/s1');
  });

  it('completion returns staff to Entry Forms', () => {
    expect(resolveRegistrationCompletionPath('s1', true)).toBe('/shows/s1/entries');
  });
});

describe('staff receipt label', () => {
  it('names Entry Forms, where every staff entry finishes', () => {
    expect(resolveRegistrationCompletionPath('s1', true)).toBe('/shows/s1/entries');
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
    const completion = resolveRegistrationCompletionPath('s1', true, FORM);
    const [pathname, query] = completion.split('?');
    expect(pathname).toBe('/shows/s1/entries');
    expect(new URLSearchParams(query).get('registration')).toBe(FORM);
  });

  it('names the form on the exit control too', () => {
    const target = resolveRegistrationExit('s1', {
      isInsideSidebar: true,
      returnFormKey: FORM,
    });
    expect(target.label).toBe('Back to entry form');
    expect(target.path).toBe(resolveRegistrationCompletionPath('s1', true, FORM));
  });

  it('is unchanged without a form to return to', () => {
    expect(resolveRegistrationCompletionPath('s1', true, null)).toBe('/shows/s1/entries');
    expect(resolveRegistrationCompletionPath('s1', false, FORM)).toBe('/shows/s1');
  });
});

describe('add another entry from the staff receipt (MYK9-1742)', () => {
  it('drops the last person and dog handoffs', () => {
    expect(buildAddAnotherEntrySearch('?exhibitor=p1&returnForm=r1&dogId=d1')).toBe(
      'start=new-exhibitor'
    );
  });

  it('drops the retired late-entry parameters of an old link (MYK9-3666)', () => {
    expect(
      buildAddAnotherEntrySearch('source=show-desk&entryMode=late&exhibitor=p1&returnForm=r1')
    ).toBe('start=new-exhibitor');
  });

  it('opens the next form on a new person, once (MYK9-3326)', () => {
    expect(buildAddAnotherEntrySearch('start=new-exhibitor')).toBe('start=new-exhibitor');
  });
});
