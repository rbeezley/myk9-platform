import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { HealthRecordsTraditionalView } from './HealthRecordsTraditionalView';
import type { VetVisitRecord } from './HealthRecordsSection.types';

const visit = {
  id: 'v1',
  reason: 'Checkup',
  visit_date: '2026-01-02',
  vet_name: 'Dr Lee',
} as unknown as VetVisitRecord;

function renderView(readOnly: boolean) {
  const onDeleteItem = vi.fn();
  render(
    <HealthRecordsTraditionalView
      vaccinationsData={[]}
      vetVisitsData={[visit]}
      medicationsData={[]}
      allergiesData={[]}
      ofaScreeningsData={[]}
      geneticScreeningsData={[]}
      vaccinationAlerts={[]}
      now={new Date('2026-06-01')}
      thirtyDaysFromNow={new Date('2026-07-01')}
      readOnly={readOnly}
      onAddItem={vi.fn()}
      onEditVaccination={vi.fn()}
      onEditMedication={vi.fn()}
      onEditAllergy={vi.fn()}
      onEditVetVisit={vi.fn()}
      onDeleteItem={onDeleteItem}
    />
  );
  return onDeleteItem;
}

describe('HealthRecordsTraditionalView readOnly', () => {
  it('hides Delete when read-only', () => {
    renderView(true);
    expect(screen.queryByRole('button', { name: /delete checkup/i })).not.toBeInTheDocument();
  });

  it('shows Delete when editable', () => {
    renderView(false);
    expect(screen.getByRole('button', { name: /delete checkup/i })).toBeInTheDocument();
  });
});
