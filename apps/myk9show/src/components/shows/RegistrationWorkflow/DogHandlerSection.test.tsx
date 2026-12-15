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
  { id: 'c3', trialId: 't2', element: 'Container', level: 'Novice', section: 'A' },
];
const selections: ClassSelectionData[] = [
  { dogId: 'willow', trialId: 't1', selectedClasses: [{ classId: 'c1' }, { classId: 'c2' }] },
];

function Harness({
  onAssign,
  picks = selections,
  initialDeferred = [],
  onDeferred,
}: {
  onAssign: (a: Record<string, HandlerInfo>) => void;
  picks?: ClassSelectionData[];
  initialDeferred?: string[];
  onDeferred?: (keys: string[]) => void;
}) {
  const [assignments, setAssignments] = useState<Record<string, HandlerInfo>>({
    'willow|c1': owner,
    'willow|c2': owner,
    'willow|c3': owner,
  });
  const [deferred, setDeferred] = useState<string[]>(initialDeferred);
  return (
    <DogHandlerSection
      selectedDogs={['willow']}
      classSelections={picks}
      deferredPairKeys={deferred}
      onDeferredChange={keys => {
        onDeferred?.(keys);
        setDeferred(keys);
      }}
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

  it('collapses the per-class fields even while entries differ', async () => {
    render(<Harness onAssign={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: /different handler for one class/i }));
    await userEvent.type(screen.getByLabelText('Interior Novice A'), 'Kim');
    await userEvent.click(screen.getByRole('button', { name: /hide per-class handlers/i }));
    expect(screen.queryByLabelText('Interior Novice A')).toBeNull();
  });

  it('clears a "decide at the show" choice for the dog when a handler is typed', async () => {
    const onDeferred = vi.fn();
    render(
      <Harness
        onAssign={vi.fn()}
        initialDeferred={['scout+willow>willow']}
        onDeferred={onDeferred}
      />
    );
    await userEvent.type(screen.getByLabelText(/who handles willow/i), 'S');
    expect(onDeferred).toHaveBeenLastCalledWith([]);
  });

  it('gives a class added later the dog-wide handler', async () => {
    const onAssign = vi.fn();
    const { rerender } = render(<Harness onAssign={onAssign} />);
    await userEvent.type(screen.getByLabelText(/who handles willow/i), 'Sam');
    const more: ClassSelectionData[] = [
      {
        dogId: 'willow',
        trialId: 't1',
        selectedClasses: [{ classId: 'c1' }, { classId: 'c2' }, { classId: 'c3' }],
      },
    ];
    rerender(<Harness onAssign={onAssign} picks={more} />);
    const last = onAssign.mock.calls.at(-1)![0] as Record<string, HandlerInfo>;
    expect(last['willow|c3']?.handlerName).toBe('Sam');
  });

  it('tells the same class in two trials apart', async () => {
    const both: ClassSelectionData[] = [
      { dogId: 'willow', trialId: 't1', selectedClasses: [{ classId: 'c1' }, { classId: 'c3' }] },
    ];
    render(<Harness onAssign={vi.fn()} picks={both} />);
    await userEvent.click(screen.getByRole('button', { name: /different handler for one class/i }));
    const labels = screen
      .getAllByRole('textbox')
      .map(input => input.getAttribute('id'))
      .filter(id => id?.startsWith('dog-handler-willow-'));
    expect(labels).toHaveLength(2);
    expect(screen.getAllByLabelText(/Container Novice A \(/)).toHaveLength(2);
  });
});
