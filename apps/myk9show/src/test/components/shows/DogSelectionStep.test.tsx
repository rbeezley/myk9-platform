import { useEffect } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { DogSelectionStep } from '@/components/shows/RegistrationWorkflow/DogSelectionStep';
import { UserRole } from '@/types/auth-types';
import { getDogDisplayName, type Dog } from '@/types/dog-types';
import { fromPartial } from '@total-typescript/shoehorn';

// Mock the dog store compat hook
vi.mock('@/hooks/useDogStoreCompat', () => ({
  useDogStoreCompat: vi.fn(),
}));

vi.mock('@/hooks/useAuthContext', async importOriginal => {
  const actual = await importOriginal();
  return {
    ...(actual as object),
    useAuthContext: () => ({ getUserRoles: () => [UserRole.EXHIBITOR] }),
  };
});

vi.mock('@/hooks/useRoleBasedData', async importOriginal => {
  const actual = await importOriginal();
  return {
    ...(actual as object),
    useCurrentUserPersonId: () => 'person-1',
  };
});

// Counts mounts, not just presence: a remount would silently wipe an
// in-progress Add Dog form (the stability contract this step now shares with
// `DogSelectionStepEnhanced`, see the INTENT comment on `renderBody`).
const addDogPanelMounts = vi.fn();

vi.mock('@/components/panels/edit', () => ({
  AddDogPanel: ({
    open,
    onClose,
    onDogCreated,
  }: {
    open: boolean;
    onClose: () => void;
    onDogCreated: (dog: Dog) => void;
  }) => {
    useEffect(() => {
      addDogPanelMounts();
    }, []);
    if (!open) return null;
    return (
      <div data-testid="add-dog-panel">
        Add dog panel
        <button type="button" onClick={onClose}>
          Close dog panel
        </button>
        <button
          type="button"
          onClick={() =>
            onDogCreated({
              id: 'dog-new',
              name: 'Rex',
              callName: 'Rex',
              breed: 'Border Collie',
              sex: 'male',
              gender: 'Male',
              ownerId: 'owner-1',
              dateOfBirth: '2020-01-01',
              registrations: [],
              status: 'active',
            })
          }
        >
          Simulate eligible dog created
        </button>
        <button
          type="button"
          onClick={() => {
            const twoMonthsAgo = new Date();
            twoMonthsAgo.setMonth(twoMonthsAgo.getMonth() - 2);
            onDogCreated({
              id: 'dog-new-ineligible',
              name: 'Pup',
              callName: 'Pup',
              breed: 'Border Collie',
              sex: 'male',
              gender: 'Male',
              ownerId: 'owner-1',
              dateOfBirth: twoMonthsAgo.toISOString(),
              registrations: [],
              status: 'active',
            });
          }}
        >
          Simulate ineligible dog created
        </button>
      </div>
    );
  },
}));

import { useDogStoreCompat } from '@/hooks/useDogStoreCompat';

const mockDog = (overrides: Partial<Dog> = {}): Dog => ({
  id: 'dog-1',
  name: 'Champion Max',
  callName: 'Max',
  breed: 'Golden Retriever',
  sex: 'male',
  gender: 'Male',
  ownerId: 'owner-1',
  dateOfBirth: '2020-01-01', // ~4+ years old, well above 6 months
  registrations: [],
  status: 'active',
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe('DogSelectionStep', () => {
  // The 252-dog case renders the full list three times (initial, filtered,
  // cleared), which is the point of the case — it is why the search has to
  // survive a long roster. It reddened `main` from the moment it landed (#2004)
  // by exceeding vitest's 10s default, and was first stabilised by raising the
  // cap alone. The cap is still here, but it no longer has to absorb an
  // avoidable 6.7s: see the two comments inside for the costs that were removed.
  // Measured under the repo's load recipe (`taskpolicy -b … --coverage`):
  // 14,665ms before, 5,873ms after.
  it.each([3, 252])(
    'finds the last of %i dogs and preserves hidden selections',
    { timeout: 45000 },
    async count => {
      const dogs = Array.from({ length: count }, (_, index) =>
        mockDog({
          id: `dog-${index + 1}`,
          callName: index === count - 1 ? 'Willow' : `Buddy ${index + 1}`,
        })
      );
      vi.mocked(useDogStoreCompat).mockReturnValue(fromPartial({ dogs, isLoading: false }));
      const onSelectionChange = vi.fn();
      const { user, rerender } = render(
        <DogSelectionStep selectedDogs={['dog-1']} onSelectionChange={onSelectionChange} />
      );
      // PASTE rather than type. The query string is deliberately awkward — it
      // pins trimming, case-insensitivity and substring matching in one go — but
      // `user.type` delivers it a keystroke at a time and each keystroke
      // re-renders the whole list. At count=252 that is nine full re-renders.
      // `paste` produces ONE input event with the identical value, so every
      // assertion below is unchanged; the component filters on the input's value,
      // not on keystroke count, so no coverage is lost.
      const searchBox = screen.getByRole('textbox', { name: /search dogs by call name/i });
      searchBox.focus();
      await user.paste('  wILLo  ');
      expect(screen.getAllByRole('checkbox')).toHaveLength(1);
      const willow = screen.getByRole('checkbox', { name: 'Select Willow' });
      willow.focus();
      await user.keyboard('[Space]');
      expect(onSelectionChange).toHaveBeenCalledWith(['dog-1', `dog-${count}`]);
      rerender(
        <DogSelectionStep
          selectedDogs={['dog-1', `dog-${count}`]}
          onSelectionChange={onSelectionChange}
        />
      );
      await user.click(screen.getByRole('button', { name: 'Clear search' }));
      // Count via the DOM, not `getAllByRole('checkbox')`.
      //
      // This one line was 6,723ms of a 12.8s test at count=252 and is what
      // actually reddened main (measured under `taskpolicy -b … --coverage`).
      // Testing Library's role query runs an accessibility-visibility check per
      // element, which is ~26ms each in jsdom; the DOM query is 11ms for all 252
      // and returns the same 252. `{ hidden: true }` is fast (60ms) but WRONG
      // here — it returns 504, counting the hidden inputs behind the styled ones.
      //
      // The accessible-name assertions below are deliberately kept as role
      // queries: they are two lookups, not 252, and they carry the semantics that
      // matter. This is only about counting rows.
      expect(document.querySelectorAll('input[type="checkbox"]')).toHaveLength(count);
      expect(screen.getByRole('checkbox', { name: 'Select Buddy 1' })).toBeChecked();
      expect(screen.getByRole('checkbox', { name: 'Select Willow' })).toBeChecked();
    }
  );

  it('distinguishes no matches from no dogs and retains restored selections', async () => {
    vi.mocked(useDogStoreCompat).mockReturnValue(
      fromPartial({ dogs: [mockDog()], isLoading: false })
    );
    const onSelectionChange = vi.fn();
    const { user } = render(
      <DogSelectionStep selectedDogs={['dog-1']} onSelectionChange={onSelectionChange} />
    );
    await user.type(screen.getByRole('textbox', { name: /search dogs by call name/i }), 'missing');
    expect(screen.getByRole('status')).toHaveTextContent('No dogs match your search');
    expect(screen.queryByText('No eligible dogs found.')).not.toBeInTheDocument();
    expect(screen.getByText('1 dog selected')).toBeInTheDocument();
    expect(onSelectionChange).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.getByRole('checkbox', { name: 'Select Max' })).toBeChecked();
  });

  // MYK9-485. The 44px touch floor used to be on the Checkbox's own className,
  // which inflated the PAINTED box to 44px around a 16px tick. jsdom has no
  // layout, so the rendered size itself is pinned in
  // `test/e2e/registration/wizardVisualQA.spec.ts`; what is pinned here is the
  // behaviour that made the override removable — the region around the control
  // still toggles the row.
  it('toggles selection from the padded region around the checkbox, not just the control', async () => {
    vi.mocked(useDogStoreCompat).mockReturnValue(
      fromPartial({ dogs: [mockDog()], isLoading: false })
    );
    const onSelectionChange = vi.fn();
    const { user } = render(
      <DogSelectionStep selectedDogs={[]} onSelectionChange={onSelectionChange} />
    );

    const control = screen.getByRole('checkbox', { name: 'Select Max' });
    const hitArea = control.parentElement;
    expect(hitArea).not.toBeNull();

    // A click that lands in the wrapper's padding, NOT on the control.
    await user.click(hitArea as HTMLElement);
    expect(onSelectionChange).toHaveBeenCalledWith(['dog-1']);

    onSelectionChange.mockClear();
    await user.click(control);
    expect(onSelectionChange).toHaveBeenCalledWith(['dog-1']);
    // Exactly once: the control stops propagation, so the card must not toggle
    // a second time and cancel it out.
    expect(onSelectionChange).toHaveBeenCalledTimes(1);
  });

  it('renders a registered name that repeats the call name only once', () => {
    const registration = {
      id: 'reg-1',
      organization: 'AKC',
      breed: 'Golden Retriever',
      registrationNumber: 'SS1',
      status: 'Active',
      isPrimary: true,
    };
    vi.mocked(useDogStoreCompat).mockReturnValue(
      fromPartial({
        dogs: [
          mockDog({
            id: 'dog-1',
            callName: 'MAPLE',
            registrations: [{ ...registration, registeredName: ' maple ' }],
          }),
          mockDog({
            id: 'dog-2',
            callName: 'JUNI',
            registrations: [{ ...registration, id: 'reg-2', registeredName: 'JUNIPER' }],
          }),
        ],
        isLoading: false,
      })
    );
    render(<DogSelectionStep selectedDogs={[]} onSelectionChange={vi.fn()} />);

    // Same name, differing only in case and padding: shown once, unquoted.
    expect(screen.getByText('MAPLE')).toBeInTheDocument();
    expect(screen.queryByText(/MAPLE\s+"/)).not.toBeInTheDocument();
    // Positive control: a genuinely different registered name still appears.
    expect(screen.getByText('JUNI "JUNIPER"')).toBeInTheDocument();
  });

  it('shows a retryable load failure rather than an empty list', async () => {
    const refetch = vi.fn();
    vi.mocked(useDogStoreCompat).mockReturnValue(
      fromPartial({ dogs: [], isLoading: false, error: 'Request failed', refetch })
    );
    const { user } = render(
      <DogSelectionStep selectedDogs={['dog-1']} onSelectionChange={vi.fn()} />
    );
    expect(screen.getByRole('alert')).toHaveTextContent("We couldn't load your dogs");
    expect(screen.queryByText('No eligible dogs found.')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refetch).toHaveBeenCalledOnce();
  });

  it('uses the page scroll on phones and constrains only medium viewports and wider', () => {
    vi.mocked(useDogStoreCompat).mockReturnValue({
      dogs: [mockDog()],
      isLoading: false,
    } as ReturnType<typeof useDogStoreCompat>);

    const { container } = render(
      <DogSelectionStep selectedDogs={[]} onSelectionChange={() => {}} />
    );

    const scrollArea = container.querySelector('.h-auto');
    expect(scrollArea).toHaveClass('md:h-[400px]');
    expect(scrollArea).not.toHaveClass('h-[55vh]');
  });

  it('renders an enabled checkbox for an eligible dog with no registrations loaded', () => {
    // Simulates the replication path where registrations array is always empty
    vi.mocked(useDogStoreCompat).mockReturnValue({
      dogs: [mockDog({ registrations: [] })],
      isLoading: false,
    } as ReturnType<typeof useDogStoreCompat>);

    render(<DogSelectionStep selectedDogs={[]} onSelectionChange={() => {}} />);

    const checkbox = screen.getByRole('checkbox');
    expect(checkbox).not.toBeDisabled();
  });

  it('renders an enabled checkbox for an eligible dog with registrations', () => {
    vi.mocked(useDogStoreCompat).mockReturnValue({
      dogs: [
        mockDog({
          registrations: [
            {
              id: 'reg-1',
              organization: 'AKC',
              registeredName: 'Champion Max',
              breed: 'Golden Retriever',
              registrationNumber: 'SS12345678',
              status: 'Active',
            },
          ],
        }),
      ],
      isLoading: false,
    } as ReturnType<typeof useDogStoreCompat>);

    render(<DogSelectionStep selectedDogs={[]} onSelectionChange={() => {}} />);

    const checkbox = screen.getByRole('checkbox');
    expect(checkbox).not.toBeDisabled();
  });

  it('renders a disabled checkbox for a dog that is too young', () => {
    const twoMonthsAgo = new Date();
    twoMonthsAgo.setMonth(twoMonthsAgo.getMonth() - 2);

    vi.mocked(useDogStoreCompat).mockReturnValue({
      dogs: [mockDog({ dateOfBirth: twoMonthsAgo.toISOString() })],
      isLoading: false,
    } as ReturnType<typeof useDogStoreCompat>);

    render(<DogSelectionStep selectedDogs={[]} onSelectionChange={() => {}} />);

    // shadcn Checkbox uses Base UI — disabled state is expressed via aria-disabled, not the
    // native disabled attribute, so we check aria-disabled="true".
    const checkbox = screen.getByRole('checkbox');
    expect(checkbox).toHaveAttribute('aria-disabled', 'true');
    const reason = screen.getByText(/too young/i);
    expect(reason).toBeInTheDocument();
    expect(reason).toHaveTextContent(/— born /);
    expect(checkbox.getAttribute('aria-describedby')?.split(' ')).toContain(reason.id);
  });

  it('shows a warning (not disabled) when registrations array is explicitly empty', () => {
    vi.mocked(useDogStoreCompat).mockReturnValue({
      dogs: [mockDog({ registrations: [] })],
      isLoading: false,
    } as ReturnType<typeof useDogStoreCompat>);

    render(<DogSelectionStep selectedDogs={[]} onSelectionChange={() => {}} />);

    const checkbox = screen.getByRole('checkbox');
    expect(checkbox).not.toBeDisabled();
    expect(screen.getByText(/no registration on file/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /add registration/i })).toBeInTheDocument();
  });

  it('opens the shared registration editor without changing the selected dogs', async () => {
    vi.mocked(useDogStoreCompat).mockReturnValue({
      dogs: [mockDog({ registrations: [] })],
      isLoading: false,
      updateDog: vi.fn(),
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useDogStoreCompat>);
    const onSelectionChange = vi.fn();
    const { user } = render(
      <DogSelectionStep selectedDogs={['dog-1']} onSelectionChange={onSelectionChange} />
    );

    await user.click(screen.getByRole('button', { name: /add registration/i }));

    expect(await screen.findByRole('heading', { name: 'Add Registration' })).toBeInTheDocument();
    expect(onSelectionChange).not.toHaveBeenCalled();
    expect(screen.getByRole('checkbox', { name: 'Select Max' })).toBeChecked();
  });

  it('does not show registration warning when registrations is undefined (replication path)', () => {
    // When loaded via replication, the Dog object may have registrations: undefined
    // vs explicitly empty — should not show warning either way
    vi.mocked(useDogStoreCompat).mockReturnValue({
      dogs: [mockDog({ registrations: undefined })],
      isLoading: false,
    } as ReturnType<typeof useDogStoreCompat>);

    render(<DogSelectionStep selectedDogs={[]} onSelectionChange={() => {}} />);

    const checkbox = screen.getByRole('checkbox');
    expect(checkbox).not.toBeDisabled();
    expect(screen.queryByText(/no registration on file/i)).not.toBeInTheDocument();
  });

  // MYK9-485 removed the third selection signal (a "Selected" badge at the far
  // end of the row, repeating what the checkbox and the card border already
  // said). What remains has to still be visible on the row itself.
  it('signals selection on the row without a redundant badge', () => {
    vi.mocked(useDogStoreCompat).mockReturnValue({
      dogs: [mockDog()],
      isLoading: false,
    } as ReturnType<typeof useDogStoreCompat>);

    const { rerender } = render(
      <DogSelectionStep selectedDogs={[]} onSelectionChange={() => {}} />
    );
    expect(screen.getByRole('checkbox', { name: 'Select Max' })).not.toBeChecked();

    rerender(<DogSelectionStep selectedDogs={['dog-1']} onSelectionChange={() => {}} />);
    expect(screen.getByRole('checkbox', { name: 'Select Max' })).toBeChecked();
    expect(screen.queryByText('Selected')).not.toBeInTheDocument();
  });

  it('calls onSelectionChange when an eligible dog checkbox is toggled', async () => {
    vi.mocked(useDogStoreCompat).mockReturnValue({
      dogs: [mockDog()],
      isLoading: false,
    } as ReturnType<typeof useDogStoreCompat>);

    const onSelectionChange = vi.fn();
    const { user } = render(
      <DogSelectionStep selectedDogs={[]} onSelectionChange={onSelectionChange} />
    );

    const checkbox = screen.getByRole('checkbox');
    await user.click(checkbox);

    expect(onSelectionChange).toHaveBeenCalledWith(['dog-1']);
    expect(onSelectionChange).toHaveBeenCalledTimes(1);
  });

  // A <Label htmlFor> pointed at this checkbox labelled Base UI's HIDDEN input,
  // so clicking the dog name both bubbled to the card and label-activated the
  // input: two toggles, and two registrations created. toHaveBeenCalledWith
  // alone cannot see it — both calls carry the same argument — so this asserts
  // the COUNT, which is the only thing that distinguishes the regression.
  it('toggles exactly once when the dog name is clicked', async () => {
    vi.mocked(useDogStoreCompat).mockReturnValue({
      dogs: [mockDog()],
      isLoading: false,
    } as ReturnType<typeof useDogStoreCompat>);

    const onSelectionChange = vi.fn();
    const { user } = render(
      <DogSelectionStep selectedDogs={[]} onSelectionChange={onSelectionChange} />
    );

    await user.click(screen.getByText(/Max/i));

    expect(onSelectionChange).toHaveBeenCalledTimes(1);
  });

  it('gives the selection checkbox an accessible name', () => {
    vi.mocked(useDogStoreCompat).mockReturnValue({
      dogs: [mockDog()],
      isLoading: false,
    } as ReturnType<typeof useDogStoreCompat>);

    render(<DogSelectionStep selectedDogs={[]} onSelectionChange={vi.fn()} />);

    // Was announced as a bare "checkbox, unchecked" on the exhibitor's first step.
    expect(screen.getByRole('checkbox', { name: /Max/i })).toBeInTheDocument();
  });

  it('shows loading state while dogs are loading', () => {
    vi.mocked(useDogStoreCompat).mockReturnValue(
      fromPartial({
        dogs: [],
        isLoading: true,
      })
    );

    render(<DogSelectionStep selectedDogs={[]} onSelectionChange={() => {}} />);

    expect(screen.getByRole('status', { name: /loading your dogs/i })).toBeInTheDocument();
  });

  // MYK9-803 round 2: this used to be the one branch with no way to add a
  // dog — round 1 only offered the link on a genuinely empty roster. The
  // 2026-09-27 production walk found an exhibitor whose dogs were all
  // ineligible had no route out either.
  it('shows empty state when dogs exist but none are eligible, and offers to add a new one', async () => {
    vi.mocked(useDogStoreCompat).mockReturnValue(
      fromPartial({
        dogs: [mockDog({ status: 'retired' })],
        isLoading: false,
      })
    );

    const { user } = render(<DogSelectionStep selectedDogs={[]} onSelectionChange={() => {}} />);

    expect(screen.getByText(/no eligible dogs found/i)).toBeInTheDocument();
    expect(screen.queryByTestId('add-dog-panel')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /add a dog/i }));
    expect(screen.getByTestId('add-dog-panel')).toBeInTheDocument();
  });

  // MYK9-803 round 1: a first-time exhibitor with zero dogs used to land on
  // the same "No eligible dogs found" dead end as an exhibitor whose dogs are
  // simply too young/inactive, with no way out of the wizard (2026-09-26
  // exhibitor walk, E47). She gets her own message and an Add a dog button.
  it('offers to add a dog when the exhibitor has no dogs at all', async () => {
    vi.mocked(useDogStoreCompat).mockReturnValue(
      fromPartial({
        dogs: [],
        isLoading: false,
      })
    );

    const { user } = render(<DogSelectionStep selectedDogs={[]} onSelectionChange={() => {}} />);

    expect(screen.queryByText(/no eligible dogs found/i)).not.toBeInTheDocument();
    expect(screen.getByText(/don't have any dogs yet/i)).toBeInTheDocument();
    expect(screen.queryByTestId('add-dog-panel')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /add a dog/i }));
    expect(screen.getByTestId('add-dog-panel')).toBeInTheDocument();
  });

  // MYK9-803 round 2 (owner production walk, 2026-09-27): "I do not see a way
  // to add a dog that is not already listed... is this because the account
  // already has dogs? If so we should offer it to accounts with dogs too."
  // Round 1 only offered the affordance on a zero-dog account.
  it('offers Add a dog even when the account already has an eligible dog', () => {
    vi.mocked(useDogStoreCompat).mockReturnValue(
      fromPartial({ dogs: [mockDog()], isLoading: false })
    );

    render(<DogSelectionStep selectedDogs={[]} onSelectionChange={() => {}} />);

    expect(screen.getByRole('button', { name: /add a dog/i })).toBeInTheDocument();
  });

  // MYK9-2990: stacked, the heading, sentence, button and search pushed the first dog under the
  // fixed summary bar on a phone. One row keeps both within a thumb's reach.
  it('puts search and Add a dog on one row, under a single heading', () => {
    vi.mocked(useDogStoreCompat).mockReturnValue(
      fromPartial({ dogs: [mockDog()], isLoading: false })
    );

    render(<DogSelectionStep selectedDogs={[]} onSelectionChange={() => {}} />);

    const search = screen.getByRole('textbox', { name: 'Search dogs by call name' });
    const add = screen.getByRole('button', { name: /add a dog/i });
    expect(search.closest('div.flex')).toBe(add.closest('div.flex'));
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(1);
    expect(screen.queryByText(/You can select multiple dogs/)).not.toBeInTheDocument();
  });

  it('marks a selected dog with a checked box and the selected outline, not color alone', () => {
    vi.mocked(useDogStoreCompat).mockReturnValue(
      fromPartial({ dogs: [mockDog()], isLoading: false })
    );
    const dog = mockDog();

    render(<DogSelectionStep selectedDogs={[dog.id]} onSelectionChange={() => {}} />);

    expect(
      screen.getByRole('checkbox', { name: `Select ${getDogDisplayName(dog)}` })
    ).toBeChecked();
    expect(document.querySelector('.myk9-dog-card.myk9-dog-card--compact.selected')).not.toBeNull();
  });

  it('opens the reused Add Dog panel in place, without navigating away from the wizard', async () => {
    vi.mocked(useDogStoreCompat).mockReturnValue(
      fromPartial({ dogs: [mockDog()], isLoading: false })
    );

    const { user } = render(<DogSelectionStep selectedDogs={[]} onSelectionChange={() => {}} />);

    expect(screen.queryByTestId('add-dog-panel')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /add a dog/i }));
    expect(screen.getByTestId('add-dog-panel')).toBeInTheDocument();
    // Still on the dog step — this is a panel opened in place, not a route change.
    expect(screen.getByText('Choose dogs to enter')).toBeInTheDocument();
  });

  it('returns to the wizard with a newly created eligible dog selected, keeping prior selections', async () => {
    vi.mocked(useDogStoreCompat).mockReturnValue(
      fromPartial({ dogs: [mockDog()], isLoading: false })
    );
    const onSelectionChange = vi.fn();
    const { user } = render(
      <DogSelectionStep selectedDogs={['dog-1']} onSelectionChange={onSelectionChange} />
    );

    await user.click(screen.getByRole('button', { name: /add a dog/i }));
    await user.click(screen.getByRole('button', { name: /simulate eligible dog created/i }));

    expect(onSelectionChange).toHaveBeenCalledWith(['dog-1', 'dog-new']);
  });

  // Acceptance: an ineligible new dog still appears (subject to the existing
  // eligibility rules) but is never silently added to the cart — the wizard
  // says why via the same disabled-checkbox/issue text every other dog uses.
  it('does not auto-select a newly created dog that fails eligibility', async () => {
    vi.mocked(useDogStoreCompat).mockReturnValue(
      fromPartial({ dogs: [mockDog()], isLoading: false })
    );
    const onSelectionChange = vi.fn();
    const { user } = render(
      <DogSelectionStep selectedDogs={[]} onSelectionChange={onSelectionChange} />
    );

    await user.click(screen.getByRole('button', { name: /add a dog/i }));
    await user.click(screen.getByRole('button', { name: /simulate ineligible dog created/i }));

    expect(onSelectionChange).not.toHaveBeenCalled();
  });

  // Mirrors `DogSelectionStepEnhanced dialog persistence`: the panel must hold
  // a stable position outside the swappable body, or a state change unrelated
  // to the dialog (dogs finishing a reload) would remount it mid-fill.
  it('keeps the Add Dog panel mounted exactly once across a body-state change', () => {
    vi.mocked(useDogStoreCompat).mockReturnValue(
      fromPartial({ dogs: [mockDog()], isLoading: false })
    );
    const { rerender } = render(
      <DogSelectionStep selectedDogs={[]} onSelectionChange={() => {}} />
    );
    expect(addDogPanelMounts).toHaveBeenCalledTimes(1);

    vi.mocked(useDogStoreCompat).mockReturnValue(
      fromPartial({ dogs: [mockDog({ status: 'retired' })], isLoading: false })
    );
    rerender(<DogSelectionStep selectedDogs={[]} onSelectionChange={() => {}} />);

    expect(screen.getByText(/no eligible dogs found/i)).toBeInTheDocument();
    expect(addDogPanelMounts).toHaveBeenCalledTimes(1);
  });
});
