import { makePaymentResolution } from '@/test/utils/paymentResolution';
import type { ReactElement, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@/test/utils/testUtils';
import { supabase } from '@/lib/supabase';
import type { WorkflowConfig } from '../RegistrationWorkflow.types';
import type { EntrySubmissionOutcome } from '@/services/database/entries';
import type { PaymentMethod } from '@/types/show-registration-types';

const {
  mockUseShowStore,
  mockUseTrialStore,
  mockUseDogStoreCompat,
  mockUseClassStoreCompat,
  mockUseUserStore,
  mockPdf,
  mockSaveAs,
} = vi.hoisted(() => ({
  mockUseShowStore: vi.fn(),
  mockUseTrialStore: vi.fn(),
  mockUseDogStoreCompat: vi.fn(),
  mockUseClassStoreCompat: vi.fn(),
  mockUseUserStore: vi.fn(),
  mockPdf: vi.fn(),
  mockSaveAs: vi.fn(),
}));

// The device's class rows, where the judge names come from.
vi.mock('../useShowClassJudges', () => ({
  useShowClassJudges: () => ({
    judgeOf: (classId: string) =>
      classId === 'class-1' ? { key: 'j1', name: 'Judge One' } : { key: 'j2', name: 'Judge Two' },
  }),
}));

vi.mock('@/store/showStore', () => ({ useShowStore: mockUseShowStore }));
vi.mock('@/store/trialStore', () => ({ useTrialStore: mockUseTrialStore }));
vi.mock('@/hooks/useDogStoreCompat', () => ({ useDogStoreCompat: mockUseDogStoreCompat }));
vi.mock('@/hooks/useClassStoreCompat', () => ({ useClassStoreCompat: mockUseClassStoreCompat }));
vi.mock('@/store/userStore', () => ({ useUserStore: mockUseUserStore }));

vi.mock('@react-pdf/renderer', () => ({
  Document: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Page: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  View: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Text: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
  Image: () => null,
  StyleSheet: { create: (styles: unknown) => styles },
  Font: { register: vi.fn(), registerHyphenationCallback: vi.fn() },
}));
vi.mock('@/features/_shared/loadReactPdf', () => ({
  loadReactPdf: () => Promise.resolve({ pdf: mockPdf }),
}));
vi.mock('file-saver', () => ({ saveAs: mockSaveAs }));

const emailHook = vi.hoisted(() => vi.fn());
vi.mock('@/features/lifecycle-emails', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/lifecycle-emails')>()),
  useRegistrationNumberNeededEmail: emailHook,
}));

import { WorkflowStepContent } from '../WorkflowStepContent';

const workflowConfig: WorkflowConfig = {
  steps: ['dog-selection', 'class-selection', 'payment', 'confirmation'],
  features: {
    bulkSelection: true,
    createNew: true,
    advancedSearch: true,
    handlerAssignment: true,
    paymentOverride: true,
    statusManagement: true,
  },
  smartDefaults: {
    autoAssignHandler: false,
    autoCalculateFees: true,
    delayRegistrationCreation: false,
  },
};

const show = {
  id: 'show-1',
  name: 'Summer Scent Work',
  organization: 'AKC',
  startDate: '2026-08-08',
  endDate: '2026-08-09',
  entryCloseDate: '2026-07-30',
  preEntryFee: '25',
  clubName: 'Prairie Dog Club',
  clubEmail: 'secretary@prairie.example',
  style: 'heritage',
  brand_color: null,
};

const trials = [
  {
    id: 'trial-1',
    showId: 'show-1',
    trialDate: '2026-08-08',
    trialNumber: 'I',
    order: '1',
    registryId: 'AKC',
    timezone: 'America/Chicago',
    confirmationDate: '2026-08-01',
  },
];

const classes = [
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
    trialId: 'trial-1',
    className: 'Advanced Exterior',
    element: 'Exterior',
    level: 'Advanced',
    section: 'B',
  },
];

const people = [
  {
    id: 'handler-2',
    firstName: 'Jamie',
    lastName: 'Smith',
    email: 'jamie@example.com',
  },
];

let dogs: Array<Record<string, unknown>>;

beforeEach(() => {
  dogs = [
    {
      id: 'dog-1',
      name: 'First Dog',
      callName: 'First',
      ownerId: 'owner-1',
      registrations: [
        {
          id: 'reg-1',
          organization: 'AKC',
          registrationNumber: 'AKC-FIRST',
          registeredName: 'First Registered Dog',
          breed: 'Beagle',
          createdAt: '2025-01-01T00:00:00Z',
          status: 'Active',
        },
      ],
    },
    {
      id: 'dog-2',
      name: 'Tera',
      callName: 'Tera',
      ownerId: 'owner-2',
      registrations: [
        {
          id: 'reg-2',
          organization: 'AKC',
          registrationNumber: 'AKC-SECOND',
          registeredName: 'Maia TeraByte Van Neerland',
          breed: 'Belgian Tervuren',
          createdAt: '2025-02-01T00:00:00Z',
          status: 'Active',
        },
      ],
    },
  ];

  mockUseShowStore.mockImplementation(
    (selector: (state: { shows: Array<typeof show> }) => unknown) => selector({ shows: [show] })
  );
  mockUseTrialStore.mockImplementation((selector: (state: { trials: typeof trials }) => unknown) =>
    selector({ trials })
  );
  mockUseDogStoreCompat.mockImplementation(() => ({ dogs }));
  mockUseClassStoreCompat.mockImplementation(() => ({ classes }));
  mockUseUserStore.mockImplementation((selector: (state: { people: typeof people }) => unknown) =>
    selector({ people })
  );
  mockPdf.mockReset();
  mockPdf.mockReturnValue({ toBlob: () => Promise.resolve(new Blob(['%PDF'])) });
  mockSaveAs.mockReset();
});

function createdOutcome(dogId: string, classId: string, entryId: string): EntrySubmissionOutcome {
  return {
    dogId,
    classId,
    outcome: 'created',
    entryId,
    waitlistEntryId: null,
    feeCents: 2_500,
    capacityOverride: false,
  };
}

function renderConfirmation(
  outcomes: EntrySubmissionOutcome[] | undefined,
  createdEntryOutcomes?: EntrySubmissionOutcome[],
  paymentMethod: PaymentMethod = 'credit_card',
  options: {
    receivedMethod?: 'check' | 'cash';
    lastEditedFirstDog?: boolean;
    mode?: 'secretary_new' | 'exhibitor';
    liveTotalFees?: number;
    paymentStatus?: string;
  } = {}
) {
  const pickOrder = [
    { dogId: 'dog-1', trialId: 'trial-1', selectedClasses: [{ classId: 'class-1' }] },
    { dogId: 'dog-2', trialId: 'trial-1', selectedClasses: [{ classId: 'class-2' }] },
  ];
  // A class edit moves that dog's selection row to the end (ClassSelectionStep.helpers).
  const selections = options.lastEditedFirstDog ? [...pickOrder].reverse() : pickOrder;

  return render(
    <WorkflowStepContent
      paymentResolution={makePaymentResolution()}
      currentStepId="confirmation"
      currentWorkflowConfig={workflowConfig}
      currentWorkflowMode={options.mode ?? 'secretary_new'}
      registrationData={{
        selectedDogs: ['dog-1', 'dog-2'],
        entries: [],
        documents: [],
        paymentMethod,
      }}
      optimisticState={{
        formData: {
          selectedDogs: ['dog-1', 'dog-2'],
          entries: [],
          documents: [],
          paymentMethod,
        },
        classSelections: selections,
        handlerAssignments: {
          'dog-2|class-2': {
            handlerId: 'handler-2',
            handlerName: 'Jamie Smith',
            isOwner: false,
          },
        },
        paymentStatus: (options.paymentStatus ?? 'paid_online') as never,
        entryStatus: 'pending' as never,
      }}
      showId="show-1"
      registrationId="registration-1"
      registrationNumber="CONF-100"
      getPaymentDetails={() => ({ receivedMethod: options.receivedMethod })}
      currentRegistrationTotalFees={options.liveTotalFees ?? 50}
      entryOutcomes={outcomes}
      createdEntryOutcomes={createdEntryOutcomes}
      onDogSelectionChange={vi.fn()}
      onClassSelectionChange={vi.fn()}
      onHandlerAssignmentChange={vi.fn()}
      onPaymentMethodChange={vi.fn()}
      onEntryStatusChange={vi.fn()}
      setEntryStatus={vi.fn()}
    />
  );
}

// MYK9-3735: the wizard's live total prices a full class at $0, and the entry just made can be
// what filled it. The receipt totals what the server committed instead.
describe('WorkflowStepContent receipt total', () => {
  it.each([
    ['the entry filled one of its classes', 25],
    ['the entry filled every class', 0],
    ['the class limit was raised again', 50],
  ])('stays at the committed fees when %s', (_when, liveTotalFees) => {
    renderConfirmation(
      [],
      [
        createdOutcome('dog-1', 'class-1', 'entry-1'),
        createdOutcome('dog-2', 'class-2', 'entry-2'),
      ],
      'check',
      { mode: 'exhibitor', liveTotalFees }
    );

    expect(screen.getByText('$50.00')).toBeInTheDocument();
  });
});

describe('WorkflowStepContent registration number email', () => {
  it('sends nothing and mounts nothing after a secretary save: the Exceptions list is the one place', () => {
    renderConfirmation([createdOutcome('dog-2', 'class-2', 'entry-2')]);

    expect(emailHook).not.toHaveBeenCalled();
  });
});

describe('WorkflowStepContent entry blanks', () => {
  it('shows the missing-registration warning before mounting PDF generation', async () => {
    dogs[1] = { ...dogs[1], registrations: [] };

    const { user } = renderConfirmation([createdOutcome('dog-2', 'class-2', 'entry-2')]);

    expect(
      screen
        .getByText('This dog has no registration for this trial’s organization.')
        .closest('[role="alert"]')
    ).toBeInTheDocument();
    expect(mockPdf).not.toHaveBeenCalled();

    await user.click(
      screen.getByRole('button', {
        name: 'Generate partly filled form for Tera entry blank',
      })
    );

    await waitFor(() => expect(mockPdf).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mockSaveAs).toHaveBeenCalledTimes(1));
  });

  // MYK9-1518: an ordinary submission surfaces no entryOutcomes at all.
  it('offers a download per created entry when the submission surfaced no outcomes', () => {
    renderConfirmation(undefined, [
      createdOutcome('dog-1', 'class-1', 'entry-1'),
      createdOutcome('dog-2', 'class-2', 'entry-2'),
    ]);

    expect(screen.getByRole('button', { name: 'Download First entry blank' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Download Tera entry blank' })).toBeEnabled();
    expect(screen.queryByText('Entry summary')).not.toBeInTheDocument();
  });

  it('builds one action per created entry with that entry’s exact data', async () => {
    const { user } = renderConfirmation([
      createdOutcome('dog-1', 'class-1', 'entry-1'),
      createdOutcome('dog-2', 'class-2', 'entry-2'),
    ]);

    expect(screen.getByRole('button', { name: 'Download First entry blank' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Download Tera entry blank' })).toBeEnabled();
    expect(mockPdf).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Download Tera entry blank' }));
    await waitFor(() => expect(mockPdf).toHaveBeenCalledTimes(1));

    const secondDocument = mockPdf.mock.calls[0]?.[0] as ReactElement<{
      dog: { registrationNumber: string };
      trials: Array<{ judgeName: string; checked: boolean }>;
    }>;

    expect(secondDocument.props.dog.registrationNumber).toBe('AKC-SECOND');
    expect(secondDocument.props.trials).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          judgeName: 'Judge Two',
          checked: true,
        }),
      ])
    );
  });
});

// MYK9-3487: the exhibitor's button only promised a form "after the draw" and never made one.
describe('WorkflowStepContent exhibitor entry blank', () => {
  const asExhibitor = () => {
    // An exhibitor's device keeps no people directory; the owner comes with the dog.
    mockUseUserStore.mockImplementation((selector: (state: { people: [] }) => unknown) =>
      selector({ people: [] })
    );
    dogs[0] = {
      ...dogs[0],
      owner: {
        id: 'owner-1',
        name: 'Pat Example',
        email: 'pat@example.com',
        phone: '555-0100',
        streetAddress: '1 Elm St',
        city: 'Topeka',
        state: 'KS',
        zipCode: '66603',
      },
    };
  };

  it('downloads a filled-in blank carrying the owner read with the dog', async () => {
    asExhibitor();
    const { user } = renderConfirmation(
      undefined,
      [createdOutcome('dog-1', 'class-1', 'entry-1')],
      'credit_card',
      { mode: 'exhibitor' }
    );

    expect(screen.queryByRole('button', { name: /print my entry blank/i })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Download First entry blank' }));
    await waitFor(() =>
      expect(mockSaveAs).toHaveBeenCalledWith(expect.any(Blob), 'first-entry-blank.pdf')
    );

    const document = mockPdf.mock.calls[0]?.[0] as ReactElement<{
      owner: Record<string, unknown>;
      dog: { registrationNumber: string };
    }>;
    expect(document.props.dog.registrationNumber).toBe('AKC-FIRST');
    expect(JSON.stringify(document.props.owner)).toContain('Pat Example');
    expect(JSON.stringify(document.props.owner)).toContain('1 Elm St');
    expect(JSON.stringify(document.props.owner)).toContain('pat@example.com');
  });

  it('says why before any press when the blank cannot be made', () => {
    asExhibitor();
    mockUseClassStoreCompat.mockImplementation(() => ({ classes: [] }));
    renderConfirmation(undefined, [createdOutcome('dog-1', 'class-1', 'entry-1')], 'credit_card', {
      mode: 'exhibitor',
    });

    expect(screen.getByText(/entry blank for First can’t be made here/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /entry blank/i })).not.toBeInTheDocument();
  });

  it('warns beside the button while the device is offline', () => {
    asExhibitor();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    renderConfirmation(undefined, [createdOutcome('dog-1', 'class-1', 'entry-1')], 'credit_card', {
      mode: 'exhibitor',
    });

    expect(screen.getByText(/You’re offline/)).toBeInTheDocument();
    vi.restoreAllMocks();
  });
});

// MYK9-1908: a Free entry's receipt printed the class fee ($35.00) as if it were owed.
describe('WorkflowStepContent receipt amount', () => {
  const outcomes = () => [
    createdOutcome('dog-1', 'class-1', 'entry-1'),
    createdOutcome('dog-2', 'class-2', 'entry-2'),
  ];

  it('prints $0.00 (Free entry) on the receipt for a Free entry', () => {
    renderConfirmation(outcomes(), undefined, 'waived');

    expect(screen.getByText('$0.00 (Free entry)')).toBeInTheDocument();
    expect(screen.queryByText('$50.00')).not.toBeInTheDocument();
  });

  it('prints the fees on the receipt for an entry that is not free', () => {
    renderConfirmation(outcomes(), undefined, 'check');

    expect(screen.getByText('$50.00')).toBeInTheDocument();
    expect(screen.queryByText(/Free entry/)).not.toBeInTheDocument();
  });
});

// MYK9-2235: the receipt said "Fees due" beside money the secretary had just recorded as received.
describe('WorkflowStepContent receipt payment label', () => {
  const outcomes = () => [
    createdOutcome('dog-1', 'class-1', 'entry-1'),
    createdOutcome('dog-2', 'class-2', 'entry-2'),
  ];

  it('says Paid by check when the secretary recorded a check received', () => {
    renderConfirmation(outcomes(), undefined, 'secretary_paid', { receivedMethod: 'check' });

    expect(screen.getByText('Total · Paid by check')).toBeInTheDocument();
    expect(screen.queryByText(/fees due/i)).not.toBeInTheDocument();
  });

  // MYK9-2474: a two-dog entry named only the first dog, and staff saw two sets of exits.
  it('names every dog with its own classes and leaves the exits to the wizard footer', () => {
    renderConfirmation(
      undefined,
      [
        createdOutcome('dog-1', 'class-1', 'entry-1'),
        createdOutcome('dog-2', 'class-2', 'entry-2'),
      ],
      'credit_card',
      { lastEditedFirstDog: true }
    );

    const first = screen.getByText('First Registered Dog');
    const second = screen.getByText('Maia TeraByte Van Neerland');
    // Picked first, listed first, even though its classes were edited last.
    expect(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText('Novice Containers')).toBeInTheDocument();
    expect(screen.getByText('Advanced Exterior')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Return to dashboard' })).not.toBeInTheDocument();
  });

  it('claims nothing about payment when the exhibitor pays by check at the show', () => {
    renderConfirmation(outcomes(), undefined, 'check');

    expect(screen.getByText('Total')).toBeInTheDocument();
    expect(screen.queryByText(/fees due|paid/i)).not.toBeInTheDocument();
  });
});

// MYK9-3893: every receipt style shares the one notice above it.
describe('WorkflowStepContent pay at the show', () => {
  it.each(['heritage', 'poster'])('is on the %s receipt screen', async style => {
    const eq = vi.fn(() => ({
      maybeSingle: () =>
        Promise.resolve({
          data: {
            registration: {
              total_amount: 2_500,
              paid_amount: 0,
              refund_amount: 0,
              card_covered_cents: 0,
            },
          },
          error: null,
        }),
    }));
    const from = vi.spyOn(supabase, 'from').mockReturnValue({ select: () => ({ eq }) } as never);
    mockUseShowStore.mockImplementation(
      (selector: (state: { shows: Array<typeof show> }) => unknown) =>
        selector({ shows: [{ ...show, style }] })
    );
    renderConfirmation(undefined, [createdOutcome('dog-1', 'class-1', 'entry-1')], 'check', {
      mode: 'exhibitor',
      paymentStatus: 'pending',
    });

    expect(
      await screen.findByText('Pay at the show: $25.00 by check, payable to Prairie Dog Club.')
    ).toBeInTheDocument();
    // The saved entry, never the wizard's temporary `reg-…` id.
    expect(from).toHaveBeenCalledWith('entries');
    expect(eq).toHaveBeenCalledWith('id', 'entry-1');
    from.mockRestore();
  });

  it('is left off a waitlist-only entry', () => {
    // The plain receipt reads this store whole.
    mockUseShowStore.mockImplementation(
      (selector?: (state: { shows: Array<typeof show> }) => unknown) =>
        selector ? selector({ shows: [show] }) : { shows: [show] }
    );
    mockUseTrialStore.mockImplementation(
      (selector?: (state: { trials: typeof trials }) => unknown) =>
        selector ? selector({ trials }) : { trials }
    );
    renderConfirmation(
      [{ ...createdOutcome('dog-1', 'class-1', 'entry-1'), outcome: 'waitlisted' }],
      undefined,
      'check',
      { mode: 'exhibitor', paymentStatus: 'pending' }
    );

    expect(screen.queryByText(/pay at the show/i)).not.toBeInTheDocument();
  });
});
