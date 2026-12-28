import { getRegistry } from '@/features/registries';
import { describe, it, expect } from 'vitest';
import { buildEntryBlankProps } from '../buildEntryBlankProps';

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const SHOW = {
  id: 'show-1',
  name: 'Spring Scent Work Trial 2026',
  club_id: 'club-1',
  start_date: '2026-06-12',
  end_date: '2026-06-14',
  entry_close_date: '2026-06-03',
  pre_entry_fee: 25,
  day_of_show_fee: 28,
  venue_name: 'Bexar County Fairgrounds',
  city: 'San Antonio',
  state: 'TX',
  address: '200 Fair Ave',
  zip_code: '78212',
  organization: 'AKC',
} as const;

const TRIALS = [
  {
    id: 'trial-1',
    show_id: 'show-1',
    name: 'Trial I',
    date: '2026-06-12',
    trial_number: 'I',
    display_order: 1,
    timezone: 'America/Chicago',
    registry_id: 'AKC',
  },
  {
    id: 'trial-2',
    show_id: 'show-1',
    name: 'Trial II',
    date: '2026-06-13',
    trial_number: 'II',
    display_order: 2,
    timezone: 'America/Chicago',
    registry_id: 'AKC',
  },
];

const CLASSES = [
  {
    id: 'cls-1',
    trial_id: 'trial-1',
    name: 'Containers · Interiors · Buried',
    // Canonical element label (singular), as real generated classes store it.
    element: 'Container',
    level: 'Novice',
    section: 'A',
    entry_fee: 25,
  },
];

const JUDGES = [
  { trial_id: 'trial-1', judgeName: 'C. Beagles' },
  { trial_id: 'trial-2', judgeName: 'M. Whitfield' },
];

const CLUB = { name: 'Bexar County Kennel Club' };

const SECRETARY = {
  name: 'James Nakamura',
  poBox: 'PO Box 4421',
  cityStateZip: 'San Antonio, TX 78212',
  email: 'secretary@bckc.org',
};

// ─── Blank mode ───────────────────────────────────────────────────────────────

describe('buildEntryBlankProps — blank mode', () => {
  const props = buildEntryBlankProps({
    show: SHOW,
    trials: TRIALS,
    classes: CLASSES,
    judges: JUDGES,
    club: CLUB,
    secretary: SECRETARY,
  });

  it('sets licenseLanguage from AKC registry', () => {
    expect(props.licenseLanguage).toBe('An A.K.C. Licensed Trial');
  });

  it('builds one trial row per trial with checked=false', () => {
    expect(props.trials).toHaveLength(2);
    expect(props.trials[0].numeral).toBe('I');
    expect(props.trials[0].checked).toBe(false);
    expect(props.trials[1].numeral).toBe('II');
    expect(props.trials[1].checked).toBe(false);
  });

  it('all dog fields are null', () => {
    expect(props.dog.registeredName).toBeNull();
    expect(props.dog.callName).toBeNull();
    expect(props.dog.breed).toBeNull();
    expect(props.dog.registrationNumber).toBeNull();
  });

  it('all owner fields are null', () => {
    expect(props.owner.ownerName).toBeNull();
    expect(props.owner.email).toBeNull();
  });

  it('totalAmount is null in blank mode', () => {
    expect(props.fees.totalAmount).toBeNull();
  });

  it('paymentMethod is null in blank mode', () => {
    expect(props.fees.paymentMethod).toBeNull();
  });

  it('clubName comes from club fixture', () => {
    expect(props.clubName).toBe('Bexar County Kennel Club');
  });
});

// ─── Pre-filled mode ──────────────────────────────────────────────────────────

// MYK9-90: registered name, breed, variety, and registration number come from
// the dog's registration with the trial's sanctioning organization (AKC here),
// not from `dogs.name` / `dogs.breed` / `dogs.akc_number`.
const DOG = {
  id: 'dog-1',
  name: 'Quill',
  call_name: 'Quill',
  color: 'Black',
  sex: 'M',
  date_of_birth: '2021-03-15',
  owner_id: 'person-1',
  registrations: [
    {
      id: 'reg-akc',
      organization: 'AKC (American Kennel Club)',
      registration_number: 'DN70123456',
      registered_name: 'Riverside Quantum Leap',
      breed: 'Labrador Retriever',
      variety: null,
      is_primary: true,
      created_at: '2022-01-01T00:00:00Z',
    },
  ],
};

const HANDLER = {
  id: 'person-1',
  first_name: 'Sarah',
  last_name: 'Nakamura',
  email: 'sarah@example.com',
  phone: '210-555-0199',
  address: '411 River Walk',
  city: 'San Antonio',
  state: 'TX',
  zip_code: '78205',
};

const DESIGNATED_HANDLER = {
  id: 'person-2',
  first_name: 'Jamie',
  last_name: 'Smith',
  email: 'jamie@example.com',
  phone: '608-555-0100',
  address: '12 Main Street',
  city: 'Madison',
  state: 'WI',
  zip_code: '53703',
};

const ENTRY = {
  id: 'entry-1',
  dog_id: 'dog-1',
  handler_id: 'person-1',
  selections: [{ trial_id: 'trial-1', class_id: 'cls-1' }],
  entry_fee: 25,
  payment_status: 'paid',
  handler: null,
};

describe('buildEntryBlankProps — pre-filled mode', () => {
  const props = buildEntryBlankProps({
    show: SHOW,
    trials: TRIALS,
    classes: CLASSES,
    judges: JUDGES,
    club: CLUB,
    secretary: SECRETARY,
    entry: ENTRY,
    dog: DOG,
    handler: HANDLER,
  });

  it('marks trial-1 row checked', () => {
    const row = props.trials.find(r => r.numeral === 'I');
    expect(row?.checked).toBe(true);
  });

  it('leaves trial-2 row unchecked', () => {
    const row = props.trials.find(r => r.numeral === 'II');
    expect(row?.checked).toBe(false);
  });

  it('populates dog fields from dog fixture', () => {
    expect(props.dog.registeredName).toBe('Riverside Quantum Leap');
    expect(props.dog.callName).toBe('Quill');
    expect(props.dog.breed).toBe('Labrador Retriever');
    expect(props.dog.registrationNumber).toBe('DN70123456');
    expect(props.dog.sex).toBe('M');
  });

  // MYK9-90 regression (tasks 3.2 / 8.3.1). Before this change the builder read
  // `dog.akc_number` — a column nothing writes, NULL for every row — so every
  // printed entry blank carried a blank registration number.
  it('carries the registration number and flags nothing missing', () => {
    expect(props.dog.registrationNumber).not.toBeNull();
    expect(props.dog.missingRegistration).toBe(false);
  });

  it('leaves §I blank and raises missingRegistration for the wrong organization', () => {
    const ukcOnly = buildEntryBlankProps({
      show: SHOW,
      trials: TRIALS,
      classes: CLASSES,
      judges: JUDGES,
      club: CLUB,
      secretary: SECRETARY,
      entry: ENTRY,
      dog: {
        ...DOG,
        registrations: [
          {
            id: 'reg-ukc',
            organization: 'UKC (United Kennel Club)',
            registration_number: 'P-999',
            registered_name: 'Some Other Name',
            breed: 'Retriever (Labrador)',
            variety: null,
            is_primary: true,
            created_at: '2022-01-01T00:00:00Z',
          },
        ],
      },
      handler: HANDLER,
    });
    // No cross-organization fallback: this AKC form must not borrow UKC values.
    expect(ukcOnly.dog.registrationNumber).toBeNull();
    expect(ukcOnly.dog.registeredName).toBeNull();
    expect(ukcOnly.dog.breed).toBeNull();
    expect(ukcOnly.dog.missingRegistration).toBe(true);
  });

  // MYK9-90 review finding: identity must resolve against the ENTRY'S trial,
  // not `trials[0]`. A show can mix registries across its trials, and keying
  // off the first trial would leak another organization's number onto the form.
  it('resolves identity from the entry’s trial when trials use different registries', () => {
    const MIXED_TRIALS = [
      { ...TRIALS[0], registry_id: 'AKC' },
      { ...TRIALS[1], registry_id: 'UKC' },
    ];
    const dogWithBoth = {
      ...DOG,
      registrations: [
        {
          id: 'reg-akc',
          organization: 'AKC (American Kennel Club)',
          registration_number: 'DN70123456',
          registered_name: 'Riverside Quantum Leap',
          breed: 'Labrador Retriever',
          variety: null,
          is_primary: true,
          created_at: '2022-01-01T00:00:00Z',
        },
        {
          id: 'reg-ukc',
          organization: 'UKC (United Kennel Club)',
          registration_number: 'P-555-222',
          registered_name: 'Quantum Leap Of Riverside',
          breed: 'Retriever (Labrador)',
          variety: null,
          is_primary: false,
          created_at: '2023-01-01T00:00:00Z',
        },
      ],
    };

    const ukcEntry = buildEntryBlankProps({
      show: SHOW,
      trials: MIXED_TRIALS,
      // The entry points at trial-2, which is the UKC trial.
      // The AKC trial's own price must not reach the UKC form.
      classes: [
        { ...CLASSES[0], id: 'cls-2', trial_id: 'trial-2' },
        { ...CLASSES[0], id: 'cls-akc', trial_id: 'trial-1', entry_fee: 99 },
      ],
      judges: JUDGES,
      club: CLUB,
      secretary: SECRETARY,
      entry: { selections: [{ trial_id: 'trial-2', class_id: 'cls-2' }], entry_fee: 25 },
      dog: dogWithBoth,
      handler: HANDLER,
    });

    expect(ukcEntry.registryId).toBe('UKC');
    expect(ukcEntry.agreementText).toBe(getRegistry('UKC').exhibitorAgreement);
    expect(ukcEntry.trials).toHaveLength(1);
    expect(ukcEntry.fees.entryFees.join()).not.toContain('varies');
    expect(ukcEntry.dog.registrationNumber).toBe('P-555-222');
    expect(ukcEntry.dog.registeredName).toBe('Quantum Leap Of Riverside');
    // The leak this guards against: trials[0] is AKC, so the old code printed
    // the AKC number on a UKC form.
    expect(ukcEntry.dog.registrationNumber).not.toBe('DN70123456');
    expect(ukcEntry.dog.missingRegistration).toBe(false);

    // Same show, same dog — an entry on the AKC trial still gets AKC values.
    const akcEntry = buildEntryBlankProps({
      show: SHOW,
      trials: MIXED_TRIALS,
      classes: CLASSES,
      judges: JUDGES,
      club: CLUB,
      secretary: SECRETARY,
      entry: { selections: [{ trial_id: 'trial-1', class_id: 'cls-1' }], entry_fee: 25 },
      dog: dogWithBoth,
      handler: HANDLER,
    });
    expect(akcEntry.dog.registrationNumber).toBe('DN70123456');
  });

  it('emits no substitute breed for a dog with no registration at all', () => {
    const unregistered = buildEntryBlankProps({
      show: SHOW,
      trials: TRIALS,
      classes: CLASSES,
      judges: JUDGES,
      club: CLUB,
      secretary: SECRETARY,
      entry: ENTRY,
      dog: { ...DOG, registrations: [] },
      handler: HANDLER,
    });
    expect(unregistered.dog.breed).toBeNull();
    expect(unregistered.dog.missingRegistration).toBe(true);
  });

  it('raises no missing-registration warning on an ASCA form (MYK9-3684)', () => {
    const asca = buildEntryBlankProps({
      show: SHOW,
      trials: TRIALS.map(trial => ({ ...trial, registry_id: 'ASCA' })),
      classes: CLASSES,
      judges: JUDGES,
      club: CLUB,
      secretary: SECRETARY,
      entry: ENTRY,
      dog: { ...DOG, registrations: [] },
      handler: HANDLER,
    });
    expect(asca.dog.registrationNumber).toBeNull();
    expect(asca.dog.missingRegistration).toBe(false);
  });

  it('populates owner from handler fixture', () => {
    expect(props.owner.ownerName).toBe('Sarah Nakamura');
    expect(props.owner.email).toBe('sarah@example.com');
  });

  it('keeps a designated handler distinct from the actual owner', () => {
    const designatedHandlerProps = buildEntryBlankProps({
      show: SHOW,
      trials: TRIALS,
      classes: CLASSES,
      judges: JUDGES,
      club: CLUB,
      secretary: SECRETARY,
      entry: ENTRY,
      dog: DOG,
      owner: HANDLER,
      handler: DESIGNATED_HANDLER,
    });

    expect(designatedHandlerProps.dog.actualOwners).toBe('Sarah Nakamura');
    expect(designatedHandlerProps.owner.ownerName).toBe('Sarah Nakamura');
    expect(designatedHandlerProps.owner.handlerName).toBe('Jamie Smith');
    expect(designatedHandlerProps.owner.email).toBe('sarah@example.com');
  });

  it('sets totalAmount from entry_fee', () => {
    expect(props.fees.totalAmount).toBe('$25.00');
  });

  it('marks the correct level cell checked', () => {
    const noviceContainer = props.levelCells.find(
      c => c.level === 'Novice' && c.element === 'Containers'
    );
    expect(noviceContainer?.checked).toBe(true);
  });

  it('other level cells are unchecked', () => {
    const others = props.levelCells.filter(c => !c.checked);
    expect(others.length).toBeGreaterThan(0);
  });

  it('paymentMethod is null when payment_status is "paid" (not a mail-in method)', () => {
    const propsWithPaid = buildEntryBlankProps({
      show: SHOW,
      trials: TRIALS,
      classes: CLASSES,
      judges: JUDGES,
      club: CLUB,
      secretary: SECRETARY,
      entry: { ...ENTRY, payment_status: 'paid' },
      dog: DOG,
      handler: HANDLER,
    });
    expect(propsWithPaid.fees.paymentMethod).toBeNull();
  });

  it('maps an online payment method to the Online checkbox', () => {
    const propsWithOnline = buildEntryBlankProps({
      show: SHOW,
      trials: TRIALS,
      classes: CLASSES,
      judges: JUDGES,
      club: CLUB,
      secretary: SECRETARY,
      entry: { ...ENTRY, payment_status: 'paid', payment_method: 'online' },
    });

    expect(propsWithOnline.fees.paymentMethod).toBe('online');
  });

  it('closeDate is null when show has no entry_close_date', () => {
    const propsNullClose = buildEntryBlankProps({
      show: { ...SHOW, entry_close_date: null },
      trials: TRIALS,
      classes: CLASSES,
      judges: JUDGES,
      club: CLUB,
      secretary: SECRETARY,
      entry: ENTRY,
      dog: DOG,
      handler: HANDLER,
    });
    expect(propsNullClose.closeDate).toBeNull();
  });
});

// ─── MYK9-662: junior handler fee ───────────────────────────────────────────────
//
// juniorHandlerAge is not covered here: MYK9-664 (20260924231700) took
// date-of-birth-based junior derivation off every surface an official can
// query, including this builder's callers, so it stays permanently null (see
// the comment in buildEntryBlankProps.ts). Only the fee — a flat, show-level
// rate with no per-handler PII — is wired up.

describe('buildEntryBlankProps — junior handler fee (MYK9-662)', () => {
  it('juniorHandlerFee is Not applicable when the show has not configured one', () => {
    const props = buildEntryBlankProps({
      show: SHOW, // no junior_handler_fee on the fixture
      trials: TRIALS,
      classes: CLASSES,
      judges: JUDGES,
      club: CLUB,
      secretary: SECRETARY,
    });
    expect(props.fees.juniorHandlerFee).toBe('Not applicable');
  });

  it('juniorHandlerFee is Not applicable when the show sets it to exactly 0', () => {
    const props = buildEntryBlankProps({
      show: { ...SHOW, junior_handler_fee: 0 },
      trials: TRIALS,
      classes: CLASSES,
      judges: JUDGES,
      club: CLUB,
      secretary: SECRETARY,
    });
    expect(props.fees.juniorHandlerFee).toBe('Not applicable');
  });

  it('juniorHandlerFee prints the show-configured amount', () => {
    const props = buildEntryBlankProps({
      show: { ...SHOW, junior_handler_fee: 15 },
      trials: TRIALS,
      classes: CLASSES,
      judges: JUDGES,
      club: CLUB,
      secretary: SECRETARY,
    });
    expect(props.fees.juniorHandlerFee).toBe('$15.00');
  });

  it('juniorHandlerAge always stays null (no live derivation from a date of birth)', () => {
    const props = buildEntryBlankProps({
      show: SHOW,
      trials: TRIALS,
      classes: CLASSES,
      judges: JUDGES,
      club: CLUB,
      secretary: SECRETARY,
      entry: ENTRY,
      dog: DOG,
      handler: HANDLER,
    });
    expect(props.owner.juniorHandlerAge).toBeNull();
  });
});

describe('buildEntryBlankProps — stored show timestamps', () => {
  it('prints the calendar day a midnight-UTC timestamp names', () => {
    const props = buildEntryBlankProps({
      show: {
        ...SHOW,
        start_date: '2027-03-20T00:00:00+00:00',
        end_date: '2027-03-21T00:00:00+00:00',
        entry_close_date: '2027-03-05T00:00:00+00:00',
      },
      trials: TRIALS,
      classes: CLASSES,
      judges: JUDGES,
      club: CLUB,
      secretary: SECRETARY,
    });
    expect(props.closeDate).toBe('5 March 2027');
    expect(props.dateRange).toBe('20 – 21 March 2027');
  });
});

// MYK9-3542: one blank carries every class the dog entered.
describe('buildEntryBlankProps — several classes', () => {
  const props = buildEntryBlankProps({
    show: SHOW,
    trials: TRIALS,
    classes: [...CLASSES, { ...CLASSES[0]!, id: 'cls-two', trial_id: 'trial-2' }],
    judges: JUDGES,
    club: CLUB,
    secretary: SECRETARY,
    entry: {
      selections: [
        { trial_id: 'trial-1', class_id: 'cls-1' },
        { trial_id: 'trial-2', class_id: 'cls-two' },
      ],
      entry_fee: 60,
    },
  });

  it('ticks every entered trial and names what was entered in it', () => {
    expect(props.trials.map(row => row.checked)).toEqual([true, true]);
    expect(props.trials.map(row => row.elementsLabel)).toEqual([
      'Entered: Novice A Container',
      'Entered: Novice A Container',
    ]);
  });

  it('ticks every entered class in the grid and prints the total', () => {
    const ticked = props.classGrid!.rows.flatMap(row =>
      row.cells.flat().filter(cell => cell.checked)
    );
    expect(ticked).toHaveLength(2);
    expect(props.fees.totalAmount).toContain('60');
  });
});

describe('buildEntryBlankProps — two elements and two levels in one trial', () => {
  const base = CLASSES[0]!;
  const props = buildEntryBlankProps({
    show: SHOW,
    trials: TRIALS,
    classes: [
      base,
      { ...base, id: 'cls-int', element: 'Interior' },
      { ...base, id: 'cls-adv', element: 'Exterior', level: 'Advanced', section: null },
    ],
    judges: JUDGES,
    club: CLUB,
    secretary: SECRETARY,
    entry: {
      selections: ['cls-1', 'cls-int', 'cls-adv'].map(class_id => ({
        trial_id: 'trial-1',
        class_id,
      })),
    },
  });

  it('groups the entered line by level', () => {
    expect(props.trials[0]!.elementsLabel).toBe(
      'Entered: Novice A Container, Interior; Advanced Exterior'
    );
  });

  it('ticks each entered element and level, and no other', () => {
    const ticked = props.levelCells.filter(cell => cell.checked);
    expect(ticked.map(cell => `${cell.level} ${cell.element}`).sort()).toEqual([
      'Advanced Exteriors',
      'Novice Containers',
      'Novice Interiors',
    ]);
  });
});

describe('buildEntryBlankProps — a level-less element beside a grid class', () => {
  const base = CLASSES[0]!;
  const props = buildEntryBlankProps({
    show: SHOW,
    trials: TRIALS,
    classes: [
      base,
      { ...base, id: 'cls-det', element: 'Detective', level: null, section: null },
      { ...base, id: 'cls-two', trial_id: 'trial-2', element: 'Interior' },
      { id: 'cls-named', trial_id: 'trial-1', name: 'Team Relay', element: '' },
    ],
    judges: JUDGES,
    club: CLUB,
    secretary: SECRETARY,
    entry: {
      selections: ['cls-1', 'cls-det', 'cls-named'].map(class_id => ({
        trial_id: 'trial-1',
        class_id,
      })),
    },
  });

  it('ticks the special element even when it is not the first class', () => {
    expect(props.levelCells.filter(c => c.checked).map(c => c.element)).toContain('Detective');
  });

  it('names a level-less element and a named class cleanly', () => {
    expect(props.trials[0]!.elementsLabel).toBe(
      'Entered: Novice A Container; Detective, Team Relay'
    );
  });

  it('still lists what an unentered trial offers', () => {
    expect(props.trials[1]!.elementsLabel).toBe('Interior');
  });
});

// A Free entry's total is zero, which must print rather than leave a line to fill in.
describe('buildEntryBlankProps — a zero total', () => {
  it('prints $0.00', () => {
    const props = buildEntryBlankProps({
      show: SHOW,
      trials: TRIALS,
      classes: CLASSES,
      judges: JUDGES,
      club: CLUB,
      secretary: SECRETARY,
      entry: { selections: [{ trial_id: 'trial-1', class_id: 'cls-1' }], entry_fee: 0 },
    });

    expect(props.fees.totalAmount).toBe('$0.00');
  });
});
