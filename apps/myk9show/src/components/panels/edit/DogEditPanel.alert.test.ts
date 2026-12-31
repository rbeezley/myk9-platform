import { describe, expect, it } from 'vitest';
import { mapDogInputToInsert } from '@/services/mappers/dogMappers';
import { dogToFormData, formDataToDog } from './DogEditPanel.helpers';

describe('Edit dog and the alert (MYK9-3828)', () => {
  it('sends no alert when this device has none, so another edit never clears it', () => {
    expect(formDataToDog(dogToFormData({ name: 'Rex' }))).not.toHaveProperty('alertBehavior');
  });

  it('still sends an intentional clear', () => {
    const form = dogToFormData({ name: 'Rex', alertBehavior: 'Sits' });
    expect(formDataToDog({ ...form, alertBehavior: '' })).toHaveProperty('alertBehavior', '');
  });

  it('leaves the column out of an insert with no alert', () => {
    expect(mapDogInputToInsert({ name: 'Rex' } as never)).not.toHaveProperty('alert_behavior');
  });
});
