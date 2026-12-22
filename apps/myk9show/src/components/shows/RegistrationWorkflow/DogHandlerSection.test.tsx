import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fromPartial } from '@total-typescript/shoehorn';
import { render, screen, userEvent } from '@/test/utils/testUtils';
import { DogHandlerSection } from './DogHandlerSection';
import { findHandlerClashes } from './handlerClashes';
import { useDogStoreCompat } from '@/hooks/useDogStoreCompat';
import { useClassStoreCompat } from '@/hooks/useClassStoreCompat';
import { useTrialStore } from '@/store/trialStore';
import type { ClassSelectionData, HandlerInfo } from '@/types/show-registration-types';

vi.mock('@/hooks/useDogStoreCompat', () => ({ useDogStoreCompat: vi.fn() }));
vi.mock('@/hooks/useClassStoreCompat', () => ({ useClassStoreCompat: vi.fn() }));

const owner: HandlerInfo = { handlerId: 'o1', handlerName: 'Pat Owner', isOwner: true };
const dogs = [
  { id: 'willow', callName: 'Willow', name: 'Willow', ownerId: 'o1', ownerName: 'Pat Owner' },
];
const classRows = [
  {
    id: 'c1',
    trialId: 't1',
    element: 'Container',
    level: 'Novice',
    section: 'A',
    className: 'Container Novice A',
  },
  { id: 'c2', trialId: 't1', element: 'Interior', level: 'Novice', section: 'A' },
  {
    id: 'c4',
    trialId: 't1',
    element: 'Interior',
    level: 'Advanced',
    section: '',
    className: 'Interior Advanced',
  },
  {
    id: 'c5',
    trialId: 't1',
    element: 'Interior',
    level: 'Advanced',
    section: '',
    className: 'Interior Advanced Preliminary',
  },
  { id: 'c3', trialId: 't2', element: 'Container', level: 'Novice', section: 'A' },
];
const selections: ClassSelectionData[] = [
  { dogId: 'willow', trialId: 't1', selectedClasses: [{ classId: 'c1' }, { classId: 'c2' }] },
];

function Harness({
  onAssign,
  picks = selections,
}: {
  onAssign: (a: Record<string, HandlerInfo>) => void;
  picks?: ClassSelectionData[];
}) {
  const [assignments, setAssignments] = useState<Record<string, HandlerInfo>>({
    'willow|c1': owner,
    'willow|c2': owner,
    'willow|c3': owner,
  });
  return (
    <DogHandlerSection
      showId="s1"
      selectedDogs={['willow']}
      classSelections={picks}
      handlerAssignments={assignments}
      onHandlerAssignmentChange={next => {
        onAssign(next);
        setAssignments(next);
      }}
    />
  );
}

/** MYK9-3296: the fields sit behind the one-line summary's Change. */
const openHandler = () =>
  userEvent.click(screen.getByRole('button', { name: /change handler for willow/i }));

const findPairKey = (picks: ClassSelectionData[]) =>
  findHandlerClashes({
    selectedDogIds: ['willow', 'scout'],
    classSelections: picks,
    dogs: [
      { id: 'willow', ownerId: 'o1', ownerName: 'Pat Owner', name: 'Willow' },
      { id: 'scout', ownerId: 'o1', ownerName: 'Pat Owner', name: 'Scout' },
    ],
    existingEntries: [],
    getClass: id => classRows.find(c => c.id === id),
  })[0]!.pairKey;

describe('DogHandlerSection (MYK9-3094)', () => {
  const initialTrials = useTrialStore.getState().trials;
  afterEach(() => {
    useTrialStore.setState({ trials: initialTrials });
  });

  beforeEach(() => {
    vi.mocked(useDogStoreCompat).mockReturnValue(fromPartial({ dogs }));
    vi.mocked(useClassStoreCompat).mockReturnValue(fromPartial({ classes: classRows }));
  });

  it('applies one typed handler to all of the dog entries', async () => {
    const onAssign = vi.fn();
    render(<Harness onAssign={onAssign} />);
    await openHandler();
    await userEvent.type(screen.getByLabelText(/handler's name for willow/i), 'Sam');
    const last = onAssign.mock.calls.at(-1)![0] as Record<string, HandlerInfo>;
    expect(last['willow|c1']?.handlerName).toBe('Sam');
    expect(last['willow|c2']?.handlerName).toBe('Sam');
    expect(last['willow|c2']?.isOwner).toBe(false);
  });

  it('changes a single entry without touching the others', async () => {
    const onAssign = vi.fn();
    render(<Harness onAssign={onAssign} />);
    await openHandler();
    await userEvent.type(screen.getByLabelText(/handler's name for willow/i), 'Sam');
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
    await openHandler();
    await userEvent.click(screen.getByRole('button', { name: /different handler for one class/i }));
    await userEvent.type(screen.getByLabelText('Interior Novice A'), 'Kim');
    await userEvent.click(screen.getByRole('button', { name: /hide per-class handlers/i }));
    expect(screen.queryByLabelText('Interior Novice A')).toBeNull();
  });

  it('tells the same class in two trials apart by trial', async () => {
    useTrialStore.setState({
      trials: [
        fromPartial({ id: 't1', showId: 's1', trialDate: '2026-12-19', trialNumber: '1' }),
        fromPartial({ id: 't2', showId: 's1', trialDate: '2026-12-20', trialNumber: '2' }),
        // Another show's trial with the same date and number must not add an ordinal.
        fromPartial({ id: 'x1', showId: 's2', trialDate: '2026-12-19', trialNumber: '1' }),
      ],
    });
    const both: ClassSelectionData[] = [
      { dogId: 'willow', trialId: 't1', selectedClasses: [{ classId: 'c1' }, { classId: 'c3' }] },
    ];
    render(<Harness onAssign={vi.fn()} picks={both} />);
    await openHandler();
    await userEvent.click(screen.getByRole('button', { name: /different handler for one class/i }));
    expect(screen.getByLabelText('Container Novice A (2026-12-19 trial 1)')).toBeInTheDocument();
    expect(screen.getByLabelText('Container Novice A (2026-12-20 trial 2)')).toBeInTheDocument();
  });

  it('keeps the words that tell two same-level classes apart even when only one is entered', async () => {
    const one: ClassSelectionData[] = [
      { dogId: 'willow', trialId: 't1', selectedClasses: [{ classId: 'c1' }, { classId: 'c5' }] },
    ];
    render(<Harness onAssign={vi.fn()} picks={one} />);
    await openHandler();
    await userEvent.click(screen.getByRole('button', { name: /different handler for one class/i }));
    expect(screen.getByLabelText('Interior Advanced Preliminary')).toBeInTheDocument();
  });

  it('still tells two same-day trials apart when their numbers repeat', async () => {
    useTrialStore.setState({
      trials: [
        fromPartial({ id: 't1', showId: 's1', trialDate: '2026-12-19', trialNumber: '1' }),
        fromPartial({ id: 't2', showId: 's1', trialDate: '2026-12-19', trialNumber: '1' }),
      ],
    });
    const both: ClassSelectionData[] = [
      { dogId: 'willow', trialId: 't1', selectedClasses: [{ classId: 'c1' }, { classId: 'c3' }] },
    ];
    render(<Harness onAssign={vi.fn()} picks={both} />);
    await openHandler();
    await userEvent.click(screen.getByRole('button', { name: /different handler for one class/i }));
    expect(screen.getByLabelText('Container Novice A (2026-12-19 trial 1 #1)')).toBeInTheDocument();
    expect(screen.getByLabelText('Container Novice A (2026-12-19 trial 1 #2)')).toBeInTheDocument();
  });

  it('reads as one line until Change, and names who was typed', async () => {
    render(<Harness onAssign={vi.fn()} />);
    expect(screen.getByText('the owner')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    await openHandler();
    await userEvent.type(screen.getByLabelText(/handler's name for willow/i), 'Sam');
    await userEvent.click(screen.getByRole('button', { name: /done handler for willow/i }));
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByText('Sam')).toBeInTheDocument();
  });

  it.each([
    [[], 'not chosen yet'],
    [['scout|willow'], 'decide at the show'],
  ])('agrees with the same-class question in its one line (%o)', (deferred, summary) => {
    vi.mocked(useDogStoreCompat).mockReturnValue(
      fromPartial({
        dogs: [...dogs, { ...dogs[0]!, id: 'scout', callName: 'Scout', name: 'Scout' }],
      })
    );
    const picks: ClassSelectionData[] = ['willow', 'scout'].map(dogId => ({
      dogId,
      trialId: 't1',
      selectedClasses: [{ classId: 'c1' }],
    }));
    const pairKey = deferred.length ? findPairKey(picks) : null;
    render(
      <DogHandlerSection
        showId="s1"
        selectedDogs={['willow', 'scout']}
        classSelections={picks}
        handlerAssignments={{}}
        onHandlerAssignmentChange={vi.fn()}
        deferredPairKeys={pairKey ? [pairKey] : []}
      />
    );
    expect(screen.getByText(summary)).toBeInTheDocument();
  });
});
