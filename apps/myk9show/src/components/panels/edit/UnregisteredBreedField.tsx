import React, { useId } from 'react';
import { FormField } from '@/components/common/FormField';
import { Input } from '@/components/ui/input';
import { AKC_BREEDS } from '@/data/breedData';

/**
 * MYK9-3694: breed for a dog with no registration number. A registered dog's
 * breed is entered on its registration instead. Typed text, so any breed fits.
 */
export const UnregisteredBreedField: React.FC<{
  value: string;
  onChange: (breed: string) => void;
}> = ({ value, onChange }) => {
  const listId = useId();
  return (
    <FormField label="Breed" fieldId="unregisteredBreed">
      <Input
        id="unregisteredBreed"
        list={listId}
        value={value}
        maxLength={120}
        onChange={e => onChange(e.target.value)}
        placeholder="Start typing a breed"
      />
      <datalist id={listId}>
        {AKC_BREEDS.map(breed => (
          <option key={breed.name} value={breed.name} />
        ))}
      </datalist>
    </FormField>
  );
};
