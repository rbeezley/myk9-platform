import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fromPartial } from '@total-typescript/shoehorn';
import { render, screen, userEvent } from '@/test/utils/testUtils';
import { DogHandlerSection } from './DogHandlerSection';
import { useDogStoreCompat } from '@/hooks/useDogStoreCompat';
import { useClassStoreCompat } from '@/hooks/useClassStoreCompat';
import type { ClassSelectionData, HandlerInfo } from '@/types/show-registration-types';

vi.mock('@/hooks/useDogStoreCompat', () => ({ useDogStoreCompat: vi.fn() }));
vi.mock('@/hooks/useClassStoreCompat', () => ({ useClassStoreCompat: vi.fn() }));

const owner: HandlerInfo = { handlerId: 'o1', handlerName: 'Pat Owner', isOwner: true };
const dogs = [
  { id: 'willow', callName: 'Willow', name: 'Willow', ownerId: 'o1', ownerName: 'Pat Owner' },
];
const classRows = [
  { id: 'c1', trialId: 't1', element: 'Container', level: 'Novice', section: 'A' },
  { id: 'c2', trialId: 't1', element: 'Interior', level: 'Novice', section: 'A' },
];
const selections: ClassSelectionData[] = [
  { dogId: 'willow', trialId: 't1', selectedClasses: [{ classId: 'c1' }, { classId: 'c2' }] },
];

function Harness({ onAssign }: { onAssign: (a: Record<string, HandlerInfo>) => void }) {
  const [assignments, setAssignments] = useState<Record<string, HandlerInfo>>({
    'willow|c1': owner,
    'willow|c2': owner,
  });
  return (
    <DogHandlerSection
      selectedDogs={['willow']}
      classSelections={selections}
      handlerAssignments={assignments}
      onHandlerAssignmentChange={next => {
        onAssign(next);
        setAssignments(next);
      }}
    />
  );
}

describe('DogHandlerSection (MYK9-3094)', () => {
  beforeEach(() => {
    vi.mocked(useDogStoreCompat).mockReturnValue(fromPartial({ dogs }));
    vi.mocked(useClassStoreCompat).mockReturnValue(fromPartial({ classes: classRows }));
  });

  it('applies one typed handler to all of the dog entries', async () => {
    const onAssign = vi.fn();
    render(<Harness onAssign={onAssign} />);
    await userEvent.type(screen.getByLabelText(/who handles willow/i), 'Sam');
    const last = onAssign.mock.calls.at(-1)![0] as Record<string, HandlerInfo>;
    expect(last['willow|c1']?.handlerName).toBe('Sam');
    expect(last['willow|c2']?.handlerName).toBe('Sam');
    expect(last['willow|c2']?.isOwner).toBe(false);
  });

  it('changes a single entry without touching the others', async () => {
    const onAssign = vi.fn();
    render(<Harness onAssign={onAssign} />);
    await userEvent.type(screen.getByLabelText(/who handles willow/i), 'Sam');
    await userEvent.click(screen.getByRole('button', { name: /different handler for one class/i }));
    const perClass = screen.getByLabelText('Interior Novice A');
    await userEvent.clear(perClass);
    await userEvent.type(perClass, 'Kim');
    const last = onAssign.mock.calls.at(-1)![0] as Record<string, HandlerInfo>;
    expect(last['willow|c1']?.handlerName).toBe('Sam');
    expect(last['willow|c2']?.handlerName).toBe('Kim');
  });
});
