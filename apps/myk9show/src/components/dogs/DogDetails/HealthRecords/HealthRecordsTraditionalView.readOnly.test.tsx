import type { ComponentProps } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import { HealthRecordsTraditionalView } from './HealthRecordsTraditionalView';

const d = '2026-01-02';
type ViewProps = ComponentProps<typeof HealthRecordsTraditionalView>;
type DataProps = Pick<
  ViewProps,
  | 'vetVisitsData'
  | 'vaccinationsData'
  | 'medicationsData'
  | 'allergiesData'
  | 'ofaScreeningsData'
  | 'geneticScreeningsData'
>;

const data = {
  vetVisitsData: [{ id: 'v1', reason: 'Checkup', visit_date: d, vet_name: 'Dr Lee' }],
  vaccinationsData: [
    { id: 'p1', vaccine_name: 'Rabies', date_given: d, expiration_date: '2027-01-02' },
  ],
  medicationsData: [{ id: 'm1', medication_name: 'Apoquel', start_date: d }],
  allergiesData: [{ id: 'a1', allergen: 'Chicken' }],
  ofaScreeningsData: [{ id: 'o1', test_type: 'hips', status: 'normal', test_date: d }],
  geneticScreeningsData: [{ id: 'g1', provider: 'Embark', test_date: d, results: [] }],
} as unknown as DataProps;

const tabs: Array<[string, RegExp]> = [
  ['Vet Visits', /delete checkup/i],
  ['Vaccinations', /delete rabies/i],
  ['Medications', /delete apoquel/i],
  ['Allergies', /delete chicken/i],
  ['OFA Screenings', /delete hips screening/i],
  ['Genetic Tests', /delete embark genetic test/i],
];

function renderView(props: { readOnly: boolean; canDelete?: boolean }) {
  const onDeleteItem = vi.fn();
  render(
    <HealthRecordsTraditionalView
      {...data}
      vaccinationAlerts={[]}
      now={new Date('2026-06-01')}
      thirtyDaysFromNow={new Date('2026-07-01')}
      onAddItem={vi.fn()}
      onEditVaccination={vi.fn()}
      onEditMedication={vi.fn()}
      onEditAllergy={vi.fn()}
      onEditVetVisit={vi.fn()}
      onDeleteItem={onDeleteItem}
      {...props}
    />
  );
  return onDeleteItem;
}

describe('HealthRecordsTraditionalView delete access', () => {
  it.each(tabs)('keeps Delete for a read-only owner on %s', async (tab, label) => {
    renderView({ readOnly: true });
    await userEvent.click(screen.getByRole('tab', { name: new RegExp(tab, 'i') }));
    expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
  });

  it.each(tabs)('hides Delete when canDelete is false on %s', async (tab, label) => {
    renderView({ readOnly: true, canDelete: false });
    await userEvent.click(screen.getByRole('tab', { name: new RegExp(tab, 'i') }));
    expect(screen.queryByRole('button', { name: label })).not.toBeInTheDocument();
  });
});
