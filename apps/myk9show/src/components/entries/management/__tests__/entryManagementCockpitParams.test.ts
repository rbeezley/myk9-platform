import { describe, expect, it } from 'vitest';
import {
  normalizeEntryManagementCockpitParams,
  writeCockpitException,
  writeCockpitFocus,
  writeCockpitQueues,
  writeCockpitScope,
  writeCockpitSearch,
  writeCockpitTab,
  writeCockpitView,
} from '../entryManagementCockpitParams';

function params(value = ''): URLSearchParams {
  return new URLSearchParams(value);
}

describe('normalizeEntryManagementCockpitParams: judge limits focus (MYK9-3054)', () => {
  it('keeps focus=judge-limits on the Waitlist tab so the scroll target survives', () => {
    const { params: out } = normalizeEntryManagementCockpitParams(
      params('tab=exceptions&exception=waitlist&focus=judge-limits')
    );
    expect(out.toString()).toBe('tab=exceptions&exception=waitlist&focus=judge-limits');
  });

  it('drops it from any other tab', () => {
    const { params: out } = normalizeEntryManagementCockpitParams(
      params('tab=exceptions&exception=pulls&focus=judge-limits')
    );
    expect(out.toString()).toBe('tab=exceptions&exception=pulls');
  });
});

describe('normalizeEntryManagementCockpitParams: a linked judge-day (MYK9-3662)', () => {
  it('keeps judgeDay on the Waitlist tab, and drops it elsewhere', () => {
    const on = (exception: string) =>
      normalizeEntryManagementCockpitParams(
        params(`tab=exceptions&exception=${exception}&judgeDay=j1%7C2027-02-10`)
      ).params.get('judgeDay');
    expect(on('waitlist')).toBe('j1|2027-02-10');
    expect(on('pulls')).toBeNull();
  });
});

describe('normalizeEntryManagementCockpitParams', () => {
  it.each([
    ['', { queues: ['all'], tab: 'registrations', exception: 'move-ups' }, ''],
    [
      'attention=missing_information',
      { queues: ['missing-information'], tab: 'registrations', exception: 'move-ups' },
      'queue=missing-information',
    ],
    [
      'payment=pending&attention=accepted',
      { queues: ['payment-due'], tab: 'registrations', exception: 'move-ups' },
      'queue=payment-due',
    ],
    [
      'entryTab=accepted',
      { queues: ['all'], tab: 'registrations', exception: 'move-ups' },
      'queue=all',
    ],
    [
      'tab=pulls&trial=trial-1&class=class-1',
      { queues: ['all'], tab: 'exceptions', exception: 'pulls' },
      'tab=exceptions&exception=pulls',
    ],
    [
      'tab=waitlist',
      { queues: ['all'], tab: 'exceptions', exception: 'waitlist' },
      'tab=exceptions&exception=waitlist',
    ],
    // MYK9-754: waitlisted dogs live in waitlist_entries, never in an entries
    // status, so a "waitlist" attention link opens the Waitlist sub-tab rather
    // than filtering entry rows that can never match.
    [
      'attention=waitlist',
      { queues: ['all'], tab: 'exceptions', exception: 'waitlist' },
      'tab=exceptions&exception=waitlist',
    ],
    [
      'attention=move-ups',
      { queues: ['all'], tab: 'exceptions', exception: 'move-ups' },
      'tab=exceptions',
    ],
    [
      'tab=exceptions&queue=pulled',
      { queues: ['all'], tab: 'exceptions', exception: 'pulls' },
      'tab=exceptions&exception=pulls',
    ],
    [
      'attention=pulled',
      { queues: ['all'], tab: 'exceptions', exception: 'pulls' },
      'tab=exceptions&exception=pulls',
    ],
    [
      'entryTab=scratches',
      { queues: ['all'], tab: 'exceptions', exception: 'pulls' },
      'tab=exceptions&exception=pulls',
    ],
    [
      'tab=exceptions&exception=waitlist',
      { queues: ['all'], tab: 'exceptions', exception: 'waitlist' },
      'tab=exceptions&exception=waitlist',
    ],
    // MYK9-1162: the Registration number needed pane is URL state like the others.
    [
      'tab=exceptions&exception=registration-needed',
      { queues: ['all'], tab: 'exceptions', exception: 'registration-needed' },
      'tab=exceptions&exception=registration-needed',
    ],
    [
      'attention=pending&person=Poppy',
      { queues: ['needs-review'], tab: 'registrations', exception: 'move-ups', search: 'Poppy' },
      'queue=needs-review&search=Poppy',
    ],
    [
      'queue=unsupported',
      {
        queues: ['all'],
        tab: 'registrations',
        exception: 'move-ups',
      },
      '',
    ],
  ])('normalizes legacy "%s" into the cockpit contract', (raw, expectedState, expectedQuery) => {
    const normalized = normalizeEntryManagementCockpitParams(params(raw));

    expect(normalized.state).toMatchObject(expectedState);
    expect(normalized.params.toString()).toBe(expectedQuery);
  });

  it('focuses the registration of a named entry, keeps that entry marked, and rejects unknown focus', () => {
    const entryToRegistration = new Map([['entry-1', 'registration-1']]);
    const validRegistrationKeys = new Set(['registration-1']);

    expect(
      normalizeEntryManagementCockpitParams(params('entry=entry-1'), {
        entryToRegistration,
        validRegistrationKeys,
      }).params.toString()
    ).toBe('registration=registration-1&entry=entry-1');
    expect(
      normalizeEntryManagementCockpitParams(params('registration=registration-other'), {
        entryToRegistration,
        validRegistrationKeys,
      }).params.toString()
    ).toBe('');
  });

  it('marks exactly the named entry only while it belongs to the open form (MYK9-2941)', () => {
    const context = {
      entryToRegistration: new Map([
        ['entry-1', 'registration-1'],
        ['entry-2', 'registration-2'],
      ]),
      validRegistrationKeys: new Set(['registration-1', 'registration-2']),
    };
    const marked = normalizeEntryManagementCockpitParams(params('entry=entry-2'), context);
    expect(marked.state.markedEntryId).toBe('entry-2');
    expect(marked.state.registrationKey).toBe('registration-2');
    // Kept as written until the roster has loaded.
    expect(normalizeEntryManagementCockpitParams(params('entry=entry-2')).state.markedEntryId).toBe(
      'entry-2'
    );
    // Unknown entry, or a form focused by hand elsewhere: nothing is marked.
    expect(
      normalizeEntryManagementCockpitParams(params('entry=gone'), context).state.markedEntryId
    ).toBeNull();
    expect(
      normalizeEntryManagementCockpitParams(
        params('registration=registration-1&entry=entry-2'),
        context
      ).params.has('entry')
    ).toBe(false);
    // A search or named dogs keep their own marks, so the entry mark is dropped.
    expect(
      normalizeEntryManagementCockpitParams(params('search=ann&entry=entry-2'), context).state
        .markedEntryId
    ).toBeNull();
    expect(
      normalizeEntryManagementCockpitParams(
        params('dogs=entry-1&entry=entry-2'),
        context
      ).params.has('entry')
    ).toBe(false);
    // Any change of focus, filter or search drops it.
    const raw = params('registration=registration-2&entry=entry-2');
    expect(writeCockpitFocus(raw, 'registration-1').has('entry')).toBe(false);
    expect(writeCockpitFocus(raw, null).has('entry')).toBe(false);
    expect(writeCockpitSearch(raw, 'ann').has('entry')).toBe(false);
    expect(writeCockpitScope(raw, [], ['c1']).has('entry')).toBe(false);
    expect(writeCockpitQueues(raw, ['all']).has('entry')).toBe(false);
  });

  it('writes queue, search, and focus without disturbing supported scope', () => {
    let next = params('trial=trial-1&class=class-1');
    next = writeCockpitQueues(next, ['payment-due']);
    next = writeCockpitSearch(next, 'Poppy');
    next = writeCockpitFocus(next, 'registration-1');

    expect(next.toString()).toBe(
      'trial=trial-1&class=class-1&queue=payment-due&search=Poppy&registration=registration-1'
    );
    expect(writeCockpitQueues(next, ['needs-review']).get('queue')).toBe('needs-review');
    expect(writeCockpitSearch(next, '').has('search')).toBe(false);
    expect(writeCockpitFocus(next, null).has('registration')).toBe(false);
  });

  it('preserves an in-progress multiword search instead of trimming each keystroke', () => {
    const next = writeCockpitSearch(params(), 'Alice ');
    const normalized = normalizeEntryManagementCockpitParams(next);

    expect(next.get('search')).toBe('Alice ');
    expect(normalized.state.search).toBe('Alice ');
    expect(normalized.params.get('search')).toBe('Alice ');
  });

  it('drops retired presentation values, density included, while preserving scope', () => {
    const normalized = normalizeEntryManagementCockpitParams(
      params('mode=day-of&view=cards&display=show-day&density=compact&trial=t1&class=c1')
    );

    expect(normalized.params.toString()).toBe('trial=t1&class=c1');
    expect(normalized.state).toMatchObject({ trialIds: ['t1'], classIds: ['c1'] });
    expect(normalized.state).not.toHaveProperty('density');
  });

  it('writes scope and canonical exception navigation while clearing incompatible focus', () => {
    const scoped = writeCockpitScope(params('registration=r1'), ['trial-1'], ['class-1']);
    expect(scoped.toString()).toBe('trial=trial-1&class=class-1');

    const exceptions = writeCockpitException(scoped, 'waitlist');
    expect(exceptions.toString()).toBe('tab=exceptions&exception=waitlist');

    expect(writeCockpitTab(exceptions, 'registrations').toString()).toBe('');

    expect(writeCockpitException(scoped, 'registration-needed').toString()).toBe(
      'tab=exceptions&exception=registration-needed'
    );
    expect(writeCockpitView(params('queue=all'), 'registration-needed').toString()).toBe(
      'tab=exceptions&exception=registration-needed'
    );
  });

  // MYK9-906: the Payment status filter was cut; a stale link must not narrow the list.
  it('reads the dogs a link names and drops them when any filter changes (MYK9-2704)', () => {
    const raw = new URLSearchParams('class=c1&dogs=e1%2Ce2');
    const normalized = normalizeEntryManagementCockpitParams(raw);
    expect(normalized.state.entryIds).toEqual(['e1', 'e2']);
    expect(normalized.params.get('dogs')).toBe('e1,e2');
    expect(writeCockpitSearch(raw, 'ann').has('dogs')).toBe(false);
    expect(writeCockpitScope(raw, [], ['c1']).has('dogs')).toBe(false);
    expect(writeCockpitQueues(raw, ['all']).has('dogs')).toBe(false);
  });

  describe('retired paymentStatus param', () => {
    it('is ignored and dropped from the normalized URL', () => {
      const normalized = normalizeEntryManagementCockpitParams(params('paymentStatus=paid_online'));
      expect(normalized.state).not.toHaveProperty('paymentStatus');
      expect(normalized.params.toString()).toBe('');
    });
  });

  // MYK9-795: one setter for the unified `ListViewTabs` row.
  describe('writeCockpitView', () => {
    it('routes a registration queue id through the Registrations tab', () => {
      const next = writeCockpitView(params('tab=exceptions&exception=waitlist'), 'payment-due');
      expect(next.toString()).toBe('queue=payment-due');
      expect(normalizeEntryManagementCockpitParams(next).state.queues).toEqual(['payment-due']);
    });

    it('routes an exception id to the Exceptions workspace', () => {
      const next = writeCockpitView(params('queue=payment-due'), 'pulls');
      expect(next.toString()).toBe('tab=exceptions&exception=pulls');
      expect(normalizeEntryManagementCockpitParams(next).state.exception).toBe('pulls');
    });

    it('preserves the other registration filters when switching queues', () => {
      const next = writeCockpitView(params('trial=t1&search=Poppy'), 'all');
      expect(next.toString()).toBe('trial=t1&search=Poppy&queue=all');
    });
  });

  // docs/plan-entries-filter-button.md, settled rules 1, 4, 9 and 12.
  describe('several queues, trials and classes', () => {
    it.each([
      [
        'queue=payment-due,needs-review',
        ['needs-review', 'payment-due'],
        'queue=needs-review%2Cpayment-due',
      ],
      ['queue=needs-review,needs-review,bogus', ['needs-review'], 'queue=needs-review'],
      ['queue=payment-due,all', ['all'], 'queue=all'],
      ['queue=bogus&payment=pending', ['payment-due'], 'queue=payment-due'],
    ])('reads "%s" in menu order, All winning', (raw, queues, query) => {
      const normalized = normalizeEntryManagementCockpitParams(params(raw));
      expect(normalized.state.queues).toEqual(queues);
      expect(normalized.params.toString()).toBe(query);
      // Canonical: normalizing again changes nothing, so the replace effect settles.
      expect(normalizeEntryManagementCockpitParams(normalized.params).params.toString()).toBe(
        query
      );
    });

    it('reads trial and class lists, and a single value as a list of one', () => {
      const normalized = normalizeEntryManagementCockpitParams(params('trial=t1,t2&class=c1'));
      expect(normalized.state).toMatchObject({ trialIds: ['t1', 't2'], classIds: ['c1'] });
    });

    it('keeps unknown trial and class ids until their lists have loaded, then drops them', () => {
      const raw = params('trial=t1,gone&class=c1,old');
      expect(normalizeEntryManagementCockpitParams(raw).state).toMatchObject({
        trialIds: ['t1', 'gone'],
        classIds: ['c1', 'old'],
      });

      const loaded = normalizeEntryManagementCockpitParams(raw, {
        knownTrialIds: new Set(['t1']),
        knownClassIds: new Set(['c1']),
      });
      expect(loaded.state).toMatchObject({ trialIds: ['t1'], classIds: ['c1'] });
      expect(loaded.params.toString()).toBe('trial=t1&class=c1');
    });

    it('drops a class outside the selected trials once their classes are known (settled rule 12)', () => {
      const raw = params('trial=t1&class=c1,c2');
      // Not known yet: nothing is dropped, so a slow load never erases a link's classes.
      expect(normalizeEntryManagementCockpitParams(raw).state.classIds).toEqual(['c1', 'c2']);

      const known = normalizeEntryManagementCockpitParams(raw, {
        selectedTrialClassIds: new Set(['c1']),
      });
      expect(known.state.classIds).toEqual(['c1']);
      expect(known.params.toString()).toBe('trial=t1&class=c1');

      // With no trial picked every class in the show is on offer, so nothing is dropped.
      expect(
        normalizeEntryManagementCockpitParams(params('class=c2'), {
          selectedTrialClassIds: new Set(['c1']),
        }).state.classIds
      ).toEqual(['c2']);
    });

    it('writes trials and classes in one step, and keeps a class with no trial', () => {
      const next = writeCockpitScope(params('trial=t1&class=c1'), [], ['c1', 'c2']);
      expect(next.toString()).toBe('class=c1%2Cc2');
      expect(normalizeEntryManagementCockpitParams(next).state.classIds).toEqual(['c1', 'c2']);
    });

    it('writes a picked queue, Needs review included, and an empty list as All', () => {
      expect(writeCockpitQueues(params('queue=all'), ['needs-review']).toString()).toBe(
        'queue=needs-review'
      );
      expect(writeCockpitQueues(params(), []).toString()).toBe('queue=all');
    });

    it('keeps an explicit queue=needs-review through normalization', () => {
      const normalized = normalizeEntryManagementCockpitParams(params('queue=needs-review'));
      expect(normalized.state).toMatchObject({ queues: ['needs-review'] });
      expect(normalized.params.toString()).toBe('queue=needs-review');
    });

    it('opens on every form when the URL names no queue, and writes none back (MYK9-1594)', () => {
      const normalized = normalizeEntryManagementCockpitParams(params('search=Poppy'));
      expect(normalized.state).toMatchObject({ queues: ['all'] });
      expect(normalized.params.toString()).toBe('search=Poppy');
    });
  });
});
