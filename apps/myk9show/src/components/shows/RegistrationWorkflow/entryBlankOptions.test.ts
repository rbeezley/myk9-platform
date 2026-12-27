import { describe, expect, it } from 'vitest';
import { buildRegistrationEntryBlankDownloads } from './entryBlankOptions';

/** A judge read answering from a class-to-name map; a class not in it is unread. */
const judges = (byClass: Record<string, string | null>) => (classId: string) => {
  const name = byClass[classId];
  return name ? { key: name, name } : name === null ? null : undefined;
};

describe('buildRegistrationEntryBlankDownloads', () => {
  it('assembles the exact created entry, registration, judge, and handler', () => {
    const result = buildRegistrationEntryBlankDownloads({
      judgeOf: judges({ 'class-1': 'First Judge', 'class-2': 'Selected Judge' }),
      show: {
        id: 'show-1',
        name: 'Summer Scent Work',
        organization: 'AKC',
        startDate: '2026-08-08',
        endDate: '2026-08-09',
        entryCloseDate: '2026-07-30',
        preEntryFee: '25',
        juniorHandlerFee: '15',
        clubName: 'Prairie Dog Club',
        clubEmail: 'secretary@prairie.example',
      },
      trials: [
        {
          id: 'trial-1',
          showId: 'show-1',
          trialDate: '2026-08-08',
          trialNumber: 'I',
          eventNumber: '2026000001',
          order: '1',
          registryId: 'AKC',
          timezone: 'America/Chicago',
        },
        {
          id: 'trial-2',
          showId: 'show-1',
          trialDate: '2026-08-09',
          trialNumber: 'II',
          order: '2',
          registryId: 'UKC',
          timezone: 'America/Chicago',
        },
      ],
      classes: [
        {
          id: 'class-1',
          trialId: 'trial-1',
          className: 'Novice Containers',
          element: 'Containers',
          level: 'Novice',
          section: 'A',
        },
        {
          id: 'class-2',
          trialId: 'trial-2',
          className: 'Advanced Exterior',
          element: 'Exterior',
          level: 'Advanced',
          section: 'B',
        },
      ],
      dogs: [
        {
          id: 'dog-1',
          name: 'First Dog',
          callName: 'First',
          ownerId: 'person-1',
          registrations: [],
        },
        {
          id: 'dog-2',
          name: 'Tera',
          callName: 'Tera',
          ownerId: 'person-2',
          sex: 'female',
          dateOfBirth: '2022-04-03',
          registrations: [
            {
              id: 'ukc-registration',
              organization: 'UKC (United Kennel Club)',
              registrationNumber: 'P935-254',
              registeredName: 'Maia TeraByte Van Neerland',
              breed: 'Belgian Tervuren',
              variety: 'Longhaired',
              isPrimary: true,
              createdAt: '2025-02-01T00:00:00Z',
              status: 'Active',
            },
          ],
        },
      ],
      people: [
        {
          id: 'person-2',
          firstName: 'Morgan',
          lastName: 'Lee',
          email: 'morgan@example.com',
          phone: '555-0200',
          streetAddress: '44 Lake Street',
          city: 'Madison',
          state: 'WI',
          zipCode: '53704',
        },
        {
          id: 'handler-2',
          firstName: 'Jamie',
          lastName: 'Smith',
          email: 'jamie@example.com',
          phone: '555-0100',
          streetAddress: '12 Main Street',
          city: 'Madison',
          state: 'WI',
          zipCode: '53703',
        },
      ],
      handlerAssignments: {
        'dog-2|class-2': {
          handlerId: 'handler-2',
          handlerName: 'Jamie Smith',
          isOwner: false,
        },
      },
      paymentMethod: 'credit_card',
      outcomes: [
        {
          dogId: 'dog-1',
          classId: 'class-1',
          outcome: 'denied',
          entryId: null,
          waitlistEntryId: null,
          feeCents: 0,
          capacityOverride: false,
        },
        {
          dogId: 'dog-2',
          classId: 'class-2',
          outcome: 'created',
          entryId: 'entry-2',
          waitlistEntryId: null,
          feeCents: 2_500,
          capacityOverride: false,
        },
      ],
    });

    expect(result.unavailable).toEqual([]);
    expect(result.downloads).toHaveLength(1);
    expect(result.downloads[0]).toMatchObject({
      key: 'entry-2',
      label: 'Tera entry blank',
      options: {
        entry: {
          selections: [{ trial_id: 'trial-2', class_id: 'class-2' }],
          entry_fee: 25,
          payment_method: 'online',
        },
        dog: {
          call_name: 'Tera',
          registrations: [
            {
              id: 'ukc-registration',
              organization: 'UKC (United Kennel Club)',
              registration_number: 'P935-254',
              registered_name: 'Maia TeraByte Van Neerland',
              breed: 'Belgian Tervuren',
              variety: 'Longhaired',
              is_primary: true,
              created_at: '2025-02-01T00:00:00Z',
            },
          ],
        },
        judges: expect.arrayContaining([
          {
            trial_id: 'trial-2',
            judgeName: 'Selected Judge',
          },
        ]),
        owner: {
          first_name: 'Morgan',
          last_name: 'Lee',
          email: 'morgan@example.com',
          phone: '555-0200',
          address: '44 Lake Street',
          city: 'Madison',
          state: 'WI',
          zip_code: '53704',
        },
        handler: {
          first_name: 'Jamie',
          last_name: 'Smith',
          email: 'jamie@example.com',
          phone: '555-0100',
          address: '12 Main Street',
          city: 'Madison',
          state: 'WI',
          zip_code: '53703',
        },
      },
    });
    // MYK9-3488: the trial's saved event number reaches the blank.
    expect(result.downloads[0]?.options.trials[0]).toMatchObject({ event_number: '2026000001' });
    // The show is hand-projected into the builder's options, so a field added to the
    // show can be dropped on the last hop: pin the fee on the real prop shape.
    expect(result.downloads[0]?.options.show).toMatchObject({
      pre_entry_fee: 25,
      junior_handler_fee: 15,
    });
  });

  it.each([
    { acceptsDayOfEntries: true, expected: 35 },
    { acceptsDayOfEntries: false, expected: null },
  ])(
    'puts the day-of fee on the blank only when day-of entries are taken ($acceptsDayOfEntries)',
    ({ acceptsDayOfEntries, expected }) => {
      const result = buildRegistrationEntryBlankDownloads({
        judgeOf: judges({}),
        show: {
          id: 'show-1',
          name: 'Summer Scent Work',
          startDate: '2026-08-08',
          endDate: '2026-08-08',
          preEntryFee: '25',
          dayOfShowFee: '35',
          acceptsDayOfEntries,
        },
        trials: [{ id: 'trial-1', showId: 'show-1', trialDate: '2026-08-08' }],
        classes: [
          {
            id: 'class-1',
            trialId: 'trial-1',
            className: 'Novice Containers',
          },
        ],
        dogs: [{ id: 'dog-1', name: 'Tera', callName: 'Tera', ownerId: 'p1', registrations: [] }],
        outcomes: [
          {
            dogId: 'dog-1',
            classId: 'class-1',
            outcome: 'created',
            entryId: 'entry-1',
            waitlistEntryId: null,
            feeCents: 2_500,
            capacityOverride: false,
          },
        ],
        people: [],
        handlerAssignments: {},
        paymentMethod: 'check',
      });

      expect(result.downloads[0]?.options.show.day_of_show_fee).toBe(expected);
    }
  );
});

// MYK9-3542: a four-class entry printed "Total enclosed $30" instead of $120.
describe('buildRegistrationEntryBlankDownloads — one blank per dog', () => {
  const created = (classId: string, feeCents = 3_000) => ({
    dogId: 'dog-1',
    classId,
    outcome: 'created' as const,
    entryId: `entry-${classId}`,
    waitlistEntryId: null,
    feeCents,
    capacityOverride: false,
  });
  const build = (
    classIds: string[],
    handlerAssignments: Parameters<
      typeof buildRegistrationEntryBlankDownloads
    >[0]['handlerAssignments'] = {},
    judgeOfB?: string,
    alsoRex: string[] = [],
    paymentMethod: 'check' | 'waived' = 'check',
    unjudged: string[] = []
  ) =>
    buildRegistrationEntryBlankDownloads({
      show: { id: 'show-1', name: 'Show', startDate: '2026-08-08', endDate: '2026-08-09' },
      trials: [
        { id: 'akc-1', showId: 'show-1', trialDate: '2026-08-08', registryId: 'AKC' },
        { id: 'akc-2', showId: 'show-1', trialDate: '2026-08-09', registryId: 'AKC' },
        { id: 'ukc-1', showId: 'show-1', trialDate: '2026-08-09', registryId: 'UKC' },
      ],
      classes: [
        { id: 'a', trialId: 'akc-1', className: 'Novice Containers' },
        { id: 'b', trialId: 'akc-1', className: 'Novice Interiors' },
        { id: 'c', trialId: 'akc-2', className: 'Novice Containers' },
        { id: 'x', trialId: 'akc-1', className: 'Novice Exterior' },
        { id: 'u', trialId: 'ukc-1', className: 'Novice Vehicle' },
      ],
      dogs: [
        { id: 'dog-1', name: 'Tera', callName: 'Tera', ownerId: 'p1', ownerName: 'Pat Doe' },
        { id: 'dog-2', name: 'Rex', callName: 'Rex', ownerId: 'p1', ownerName: 'Pat Doe' },
      ],
      outcomes: [
        ...classIds.map(id => created(id)),
        ...alsoRex.map(id => ({ ...created(id, 2_000), dogId: 'dog-2' })),
      ],
      people: [],
      handlerAssignments,
      paymentMethod,
      judgeOf: judges({
        a: 'Judge One',
        c: 'Judge Two',
        x: 'Judge Four',
        ...Object.fromEntries(unjudged.map(id => [id, null])),
        ...(judgeOfB && { b: judgeOfB }),
      }),
    });

  it('carries every class and the full total, including a class with no judge yet', () => {
    const { downloads, unavailable } = build(['a', 'b', 'c']);

    expect(unavailable).toEqual([]);
    expect(downloads.map(d => d.label)).toEqual(['Tera entry blank']);
    expect(downloads[0]?.options.entry).toMatchObject({
      selections: [
        { trial_id: 'akc-1', class_id: 'a' },
        { trial_id: 'akc-1', class_id: 'b' },
        { trial_id: 'akc-2', class_id: 'c' },
      ],
      entry_fee: 90,
    });
  });

  it('prints one blank per registry, each with its own total', () => {
    const { downloads } = build(['a', 'u']);

    expect(downloads.map(d => [d.label, d.options.entry?.entry_fee])).toEqual([
      ['Tera AKC entry blank', 30],
      ['Tera UKC entry blank', 30],
    ]);
  });

  // The form has one handler line, and a long list of names and classes is cut off in print.
  it('prints one blank per handler, each with its own classes and total', () => {
    const jamie = { handlerId: 'h', handlerName: 'Jamie Smith', isOwner: false };
    const { downloads } = build(['a', 'b', 'c'], {
      'dog-1|b': jamie,
      'dog-1|c': { ...jamie, handlerName: 'jamie smith' },
    });

    expect(
      downloads.map(d => [d.label, d.options.handler?.first_name, d.options.entry?.entry_fee])
    ).toEqual([
      ['Tera entry blank (owner handling)', undefined, 30],
      ['Tera entry blank (Jamie Smith)', 'Jamie', 60],
    ]);
  });

  it('labels both splits when a dog has two registries and two handlers', () => {
    const { downloads } = build(['a', 'u'], {
      'dog-1|u': { handlerId: 'h', handlerName: 'Jamie Smith', isOwner: false },
    });

    expect(downloads.map(d => d.label)).toEqual([
      'Tera AKC entry blank (owner handling)',
      'Tera UKC entry blank (Jamie Smith)',
    ]);
  });

  it('names both judges when the entered classes in a trial have different ones', () => {
    const { downloads } = build(['a', 'b', 'c'], {}, 'Judge Three');

    expect(downloads[0]?.options.judges).toEqual([
      { trial_id: 'akc-1', judgeName: 'Judge One / Judge Three' },
      { trial_id: 'akc-2', judgeName: 'Judge Two' },
    ]);
  });

  it('keeps two dogs apart, each with its own classes and total', () => {
    const { downloads } = build(['a'], {}, undefined, ['b', 'c']);

    expect(
      downloads.map(d => [
        d.label,
        d.options.entry?.selections?.map(x => x.class_id),
        d.options.entry?.entry_fee,
      ])
    ).toEqual([
      ['Tera entry blank', ['a'], 30],
      ['Rex entry blank', ['b', 'c'], 40],
    ]);
  });

  it('keeps one blank when a class names the owner as its handler', () => {
    const { downloads } = build(['a', 'b'], {
      'dog-1|a': { handlerId: 'p1', handlerName: 'Pat Doe', isOwner: true },
    });

    expect(downloads).toHaveLength(1);
    expect(downloads[0]?.options.handler).toBeUndefined();
  });

  it('treats a padded handler name as the same person', () => {
    const jamie = { handlerId: 'h', handlerName: 'Jamie Smith', isOwner: false };
    const { downloads } = build(['a', 'b'], {
      'dog-1|a': jamie,
      'dog-1|b': { ...jamie, handlerName: ' Jamie Smith ' },
    });

    expect(downloads).toHaveLength(1);
  });

  it('names the trial’s judge on a trial the dog did not enter', () => {
    const { downloads } = build(['a']);

    expect(downloads[0]?.options.judges).toContainEqual({
      trial_id: 'akc-2',
      judgeName: 'Judge Two',
    });
  });

  it('says once that a dog’s blank cannot be assembled', () => {
    expect(build(['gone', 'also-gone']).unavailable).toHaveLength(1);
  });

  it('names a judge once when both entered classes in a trial are theirs', () => {
    const { downloads } = build(['a', 'b'], {}, 'Judge One');

    expect(downloads[0]?.options.judges).toContainEqual({
      trial_id: 'akc-1',
      judgeName: 'Judge One',
    });
  });

  it('names every judge in the trial when an entered class has none yet', () => {
    const { downloads } = build(['b', 'x'], {}, undefined, [], 'check', ['b']);

    expect(downloads[0]?.options.judges).toContainEqual({
      trial_id: 'akc-1',
      judgeName: 'Judge One / Judge Four, some to be announced',
    });
  });

  it('claims nothing for a trial with a class whose judge has not been read', () => {
    const { downloads } = build(['b', 'x'], {}, undefined);

    expect(downloads[0]?.options.judges).toEqual([{ trial_id: 'akc-2', judgeName: 'Judge Two' }]);
  });

  // MYK9-3644
  it('claims nothing while any class is unread, even beside one known to have no judge', () => {
    // 'b' is entered and unread; 'x' is known to have none.
    const { downloads } = build(['b'], {}, undefined, [], 'check', ['x']);

    expect(downloads[0]?.options.judges).toEqual([{ trial_id: 'akc-2', judgeName: 'Judge Two' }]);
  });

  it('says some are to be announced when a class is known to have no judge', () => {
    const { downloads } = build(['b'], {}, undefined, [], 'check', ['b', 'u']);

    expect(downloads[0]?.options.judges).toContainEqual({
      trial_id: 'akc-1',
      judgeName: 'Judge One / Judge Four, some to be announced',
    });
    expect(downloads[0]?.options.judges).toContainEqual({
      trial_id: 'ukc-1',
      judgeName: 'Judge to be announced',
    });
  });

  it('names only the dog’s own judge when its classes are judged and another is not', () => {
    const { downloads } = build(['a'], {}, undefined, [], 'check', ['b']);

    expect(downloads[0]?.options.judges).toContainEqual({
      trial_id: 'akc-1',
      judgeName: 'Judge One',
    });
  });

  it('claims nothing beside the dog’s own judged class while another class is unread', () => {
    // 'b' is in the same trial and has not been read.
    const { downloads } = build(['a']);

    expect(downloads[0]?.options.judges).toEqual([{ trial_id: 'akc-2', judgeName: 'Judge Two' }]);
  });

  // The server still returns the class price for a Free entry; nothing is owed on it.
  it('prints nothing owed on a Free entry’s blank', () => {
    const { downloads } = build(['a', 'b'], {}, undefined, [], 'waived');

    expect(downloads[0]?.options.entry?.entry_fee).toBe(0);
  });

  it('still offers the other dog’s blank when one dog’s cannot be assembled', () => {
    const { downloads } = build(['a', 'gone'], {}, undefined, ['b']);

    expect(downloads.map(d => d.label)).toEqual(['Rex entry blank']);
  });

  it('offers no partial blank when one of the dog’s classes cannot be assembled', () => {
    const { downloads, unavailable } = build(['a', 'gone']);

    expect(downloads).toEqual([]);
    expect(unavailable).toEqual([
      {
        key: 'dog-1',
        reason:
          'The entry blank for Tera can’t be made here because this device doesn’t have all of its class details. The entry itself was filed.',
      },
    ]);
  });
});
