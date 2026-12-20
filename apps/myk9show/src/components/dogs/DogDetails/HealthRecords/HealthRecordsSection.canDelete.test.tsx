import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import HealthRecordsSection from './HealthRecordsSection';
import type { HealthEvent } from './HealthTimeline';

const query = { data: [] as unknown[], isLoading: false, isError: false, error: null };
const mutation = { isPending: false, mutateAsync: vi.fn(), mutate: vi.fn() };

vi.mock('@/hooks/queries/useHealthDatabase', () => ({
  useDogHealthDataQuery: () => ({
    vaccinations: query,
    medications: query,
    allergies: query,
    vetVisits: query,
    ofaScreenings: query,
    geneticScreenings: query,
    isLoading: false,
    isError: false,
    error: null,
  }),
  useVaccinationsQuery: () => query,
  useCreateVaccinationMutation: () => mutation,
  useCreateMedicationMutation: () => mutation,
  useCreateAllergyMutation: () => mutation,
  useCreateVetVisitMutation: () => mutation,
  useCreateOFAScreeningMutation: () => mutation,
  useCreateGeneticScreeningMutation: () => mutation,
  useUpdateVaccinationMutation: () => mutation,
  useUpdateMedicationMutation: () => mutation,
  useUpdateAllergyMutation: () => mutation,
  useUpdateVetVisitMutation: () => mutation,
  useDeleteVaccinationMutation: () => mutation,
  useDeleteMedicationMutation: () => mutation,
  useDeleteAllergyMutation: () => mutation,
  useDeleteVetVisitMutation: () => mutation,
  useDeleteOFAScreeningMutation: () => mutation,
  useDeleteGeneticScreeningMutation: () => mutation,
}));
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ user: { id: 'user-1' } }),
}));

const event = {
  recordId: 'p1',
  recordType: 'vaccination',
  title: 'Rabies shot',
} as unknown as HealthEvent;

// The timeline is the only view the non-owner surface renders, so expose its
// delete handler: present only when the section allows deleting.
vi.mock('./HealthTimeline', () => ({
  HealthTimeline: ({ onDeleteEvent }: { onDeleteEvent?: (e: HealthEvent) => void }) =>
    onDeleteEvent ? (
      <button onClick={() => onDeleteEvent(event)}>timeline-delete</button>
    ) : (
      <span>no-timeline-delete</span>
    ),
}));

describe('HealthRecordsSection delete access', () => {
  it('keeps Delete for a read-only owner (canDelete defaults on)', async () => {
    render(<HealthRecordsSection user={{ isPremium: false }} dogId="d1" readOnly />);
    await userEvent.click(screen.getByRole('button', { name: 'timeline-delete' }));
    expect(await screen.findByText(/delete this health record/i)).toBeInTheDocument();
  });

  it('removes the timeline delete handler when canDelete is false', () => {
    render(
      <HealthRecordsSection
        user={{ isPremium: false }}
        dogId="d1"
        vaccinationsOnly
        readOnly
        canDelete={false}
      />
    );
    expect(screen.getByText('no-timeline-delete')).toBeInTheDocument();
  });
});
