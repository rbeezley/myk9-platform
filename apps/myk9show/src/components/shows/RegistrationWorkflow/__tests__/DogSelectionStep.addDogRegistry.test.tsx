/**
 * MYK9-2983 — the simple exhibitor dog step must hand the show's registry to
 * the Add Dog panel it opens, so the Registration Organization starts on it
 * instead of "Select organization". Exercises DogSelectionStep → AddDogPanel;
 * testing the panel prop alone misses the omitted prop on this step.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { fromPartial } from '@total-typescript/shoehorn';
import { render } from '@/test/utils/testUtils';
import { DogSelectionStep } from '@/components/shows/RegistrationWorkflow/DogSelectionStep';
import type { Dog } from '@/types/dog-types';
import { resetQuickCreateMocks, quickCreateMocks } from '@/test/quickCreate/quickCreateFlowMocks';

let storeDogs: Dog[] = [];

vi.mock('@/hooks/usePeopleQuery', () => ({
  usePeopleQuery: () => ({ data: [], isLoading: false }),
}));
vi.mock('@/hooks/useDogStoreCompat', () => ({
  useDogStoreCompat: () => ({
    addDog: quickCreateMocks.addDog,
    addDogOfflineFirst: quickCreateMocks.addDogOfflineFirst,
    updateDog: quickCreateMocks.updateDog,
    dogs: storeDogs,
    isLoading: false,
    error: null,
  }),
}));
vi.mock(
  '@/components/ui/popover',
  async () => (await import('@/test/quickCreate/quickCreateFlowMocks')).popoverModule
);

const seededDog = fromPartial<Dog>({
  id: 'dog-1',
  name: 'Champion Maple',
  callName: 'Maple',
  breed: 'Golden Retriever',
  gender: 'Female',
  ownerId: 'owner-1',
  dateOfBirth: '2020-01-01',
  status: 'active',
  registrations: [],
  registrationsReadComplete: true,
});

beforeEach(() => {
  resetQuickCreateMocks();
  storeDogs = [];
});

describe('DogSelectionStep Add Dog panel registry (MYK9-2983)', () => {
  it.each([
    ['AKC', 'AKC (American Kennel Club)'],
    ['UKC', 'UKC (United Kennel Club)'],
    ['ASCA', 'ASCA (Australian Shepherd Club of America)'],
  ])('empty list: "Add a dog" starts on the %s registry', async (registry, label) => {
    const { user } = render(
      <DogSelectionStep selectedDogs={[]} onSelectionChange={vi.fn()} showRegistryId={registry} />
    );
    await user.click(await screen.findByRole('button', { name: /Add a dog/ }));
    expect(
      await screen.findByRole('combobox', { name: /Registration Organization/ })
    ).toHaveTextContent(label);
  });

  it.each([
    ['UKC', 'UKC (United Kennel Club)'],
    ['ASCA', 'ASCA (Australian Shepherd Club of America)'],
  ])('with dogs: "Add a dog" starts on the %s registry', async (registry, label) => {
    storeDogs = [seededDog];
    const { user } = render(
      <DogSelectionStep selectedDogs={[]} onSelectionChange={vi.fn()} showRegistryId={registry} />
    );
    await user.click(await screen.findByRole('button', { name: /Add a dog/ }));
    expect(
      await screen.findByRole('combobox', { name: /Registration Organization/ })
    ).toHaveTextContent(label);
  });

  it.each([
    ['AKC', 'AKC (American Kennel Club)'],
    ['UKC', 'UKC (United Kennel Club)'],
  ])(
    '"Add registration" on a dog starts on the %s registry (MYK9-2997)',
    async (registry, label) => {
      storeDogs = [seededDog];
      const { user } = render(
        <DogSelectionStep selectedDogs={[]} onSelectionChange={vi.fn()} showRegistryId={registry} />
      );
      await user.click(await screen.findByRole('button', { name: /Add registration/ }));
      expect(
        await screen.findByRole('combobox', { name: /Registration Organization/ })
      ).toHaveTextContent(label);
    }
  );

  it('asks no registration of a dog entering an ASCA show (MYK9-3684)', async () => {
    storeDogs = [seededDog];
    render(
      <DogSelectionStep selectedDogs={[]} onSelectionChange={vi.fn()} showRegistryId="ASCA" />
    );
    expect(await screen.findByRole('button', { name: /Add a dog/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Add registration/ })).not.toBeInTheDocument();
  });

  it('"Add registration" keeps the manual choice when the show registry is unknown', async () => {
    storeDogs = [seededDog];
    const { user } = render(<DogSelectionStep selectedDogs={[]} onSelectionChange={vi.fn()} />);
    await user.click(await screen.findByRole('button', { name: /Add registration/ }));
    expect(
      await screen.findByRole('combobox', { name: /Registration Organization/ })
    ).toHaveTextContent(/Select organization/);
  });

  it('keeps the manual choice when the show registry is unknown', async () => {
    const { user } = render(<DogSelectionStep selectedDogs={[]} onSelectionChange={vi.fn()} />);
    await user.click(await screen.findByRole('button', { name: /Add a dog/ }));
    expect(
      await screen.findByRole('combobox', { name: /Registration Organization/ })
    ).toHaveTextContent(/Select organization/);
  });
});
