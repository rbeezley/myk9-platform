import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fromPartial } from '@total-typescript/shoehorn';
import { render, screen, userEvent } from '@/test/utils/testUtils';
import { HandlerClashSection } from './HandlerClashSection';
import type { ClashExistingEntry } from './handlerClashes';
import { useDogStoreCompat } from '@/hooks/useDogStoreCompat';
import { useClassStoreCompat } from '@/hooks/useClassStoreCompat';
import type { ClassSelectionData, HandlerInfo } from '@/types/show-registration-types';

vi.mock('@/hooks/useDogStoreCompat', () => ({ useDogStoreCompat: vi.fn() }));
vi.mock('@/hooks/useClassStoreCompat', () => ({ useClassStoreCompat: vi.fn() }));

const owner: HandlerInfo = { handlerId: 'o1', handlerName: 'Pat Owner', isOwner: true };

const dogs = [
  { id: 'willow', callName: 'Willow', name: 'Willow', ownerId: 'o1', ownerName: 'Pat Owner' },
  { id: 'scout', callName: 'Scout', name: 'Scout', ownerId: 'o1', ownerName: 'Pat Owner' },
];

const classRows = [
  { id: 'cNovA', trialId: 't1', element: 'Container', level: 'Novice', section: 'A' },
  { id: 'cNovB', trialId: 't1', element: 'Container', level: 'Novice', section: 'B' },
  { id: 'iNovA', trialId: 't1', element: 'Interior', level: 'Novice', section: 'A' },
];

const pick = (dogId: string, classId: string): ClassSelectionData => ({
  dogId,
  trialId: 't1',
  selectedClasses: [{ classId }],
});

interface HarnessProps {
  selections: ClassSelectionData[];
  selectedDogs?: string[];
  existing?: ClashExistingEntry[];
  onPending: (count: number) => void;
  onAssign: (next: Record<string, HandlerInfo>) => void;
}

function Harness({
  selections,
  selectedDogs = ['willow', 'scout'],
  existing = [],
  onPending,
  onAssign,
}: HarnessProps) {
  const [assignments, setAssignments] = useState<Record<string, HandlerInfo>>(() =>
    Object.fromEntries(
      selections.flatMap(s => s.selectedClasses.map(c => [`${s.dogId}|${c.classId}`, owner]))
    )
  );
  const [deferred, setDeferred] = useState<string[]>([]);
  return (
    <HandlerClashSection
      selectedDogs={selectedDogs}
      classSelections={selections}
      existingEntries={existing}
      handlerAssignments={assignments}
      onHandlerAssignmentChange={next => {
        onAssign(next);
        setAssignments(next);
      }}
      deferredPairKeys={deferred}
      onDeferredChange={setDeferred}
      onPendingChange={onPending}
    />
  );
}

describe('HandlerClashSection (MYK9-2021)', () => {
  beforeEach(() => {
    vi.mocked(useDogStoreCompat).mockReturnValue(fromPartial({ dogs }));
    vi.mocked(useClassStoreCompat).mockReturnValue(fromPartial({ classes: classRows }));
  });

  it('asks nothing when the two dogs are in different elements', () => {
    const onPending = vi.fn();
    render(
      <Harness
        selections={[pick('willow', 'cNovA'), pick('scout', 'iNovA')]}
        onPending={onPending}
        onAssign={vi.fn()}
      />
    );
    expect(screen.queryByTestId('handler-clashes')).toBeNull();
    expect(screen.queryByText(/Handlers assigned/)).toBeNull();
    expect(onPending).toHaveBeenLastCalledWith(0, null);
  });

  it('names the dogs and the class, and keeps Continue blocked until answered', () => {
    const onPending = vi.fn();
    render(
      <Harness
        selections={[pick('willow', 'cNovA'), pick('scout', 'cNovA')]}
        onPending={onPending}
        onAssign={vi.fn()}
      />
    );
    expect(
      screen.getByText('Willow and Scout are both in Container Novice A. Who handles Scout?')
    ).toBeInTheDocument();
    expect(onPending).toHaveBeenLastCalledWith(
      1,
      'Willow and Scout are both in Container Novice A. Who handles Scout?'
    );
  });

  it('treats Novice A and Novice B as one class', () => {
    render(
      <Harness
        selections={[pick('willow', 'cNovA'), pick('scout', 'cNovB')]}
        onPending={vi.fn()}
        onAssign={vi.fn()}
      />
    );
    expect(screen.getByText(/in Container Novice\. Who handles Scout\?/)).toBeInTheDocument();
  });

  it('writes a typed name as the second dog handler and answers the question', async () => {
    const onPending = vi.fn();
    const onAssign = vi.fn();
    render(
      <Harness
        selections={[pick('willow', 'cNovA'), pick('scout', 'cNovA')]}
        onPending={onPending}
        onAssign={onAssign}
      />
    );
    await userEvent.type(screen.getByRole('textbox'), 'Sam');
    expect(onAssign).toHaveBeenLastCalledWith(
      expect.objectContaining({
        'scout|cNovA': { handlerId: '', handlerName: 'Sam', isOwner: false },
        'willow|cNovA': expect.objectContaining({ isOwner: true }),
      })
    );
    expect(onPending).toHaveBeenLastCalledWith(0, null);
    // A typed name is the answer, so "at the show" cannot be given beside it.
    expect(screen.getByRole('checkbox', { name: 'Decide at the show' })).toHaveAttribute(
      'aria-disabled',
      'true'
    );
  });

  it('lets her decide at the show, leaving the owner as handler', async () => {
    const onPending = vi.fn();
    const onAssign = vi.fn();
    render(
      <Harness
        selections={[pick('willow', 'cNovA'), pick('scout', 'cNovA')]}
        onPending={onPending}
        onAssign={onAssign}
      />
    );
    const button = screen.getByRole('checkbox', { name: 'Decide at the show' });
    await userEvent.click(button);
    expect(onAssign).toHaveBeenLastCalledWith(
      expect.objectContaining({
        'scout|cNovA': { handlerId: 'o1', handlerName: 'Pat Owner', isOwner: true },
      })
    );
    expect(button).toBeChecked();
    expect(screen.getByRole('textbox')).toBeDisabled();
    expect(onPending).toHaveBeenLastCalledWith(0, null);
  });

  it('catches a dog entered now when her other dog is already entered in that class', () => {
    render(
      <Harness
        selectedDogs={['scout']}
        selections={[pick('scout', 'cNovB')]}
        existing={[{ dogId: 'willow', classId: 'cNovA' }]}
        onPending={vi.fn()}
        onAssign={vi.fn()}
      />
    );
    expect(screen.getByText(/Willow and Scout are both in/)).toBeInTheDocument();
  });

  it('is answered by a handler on a filed entry, and not by the owner typing their own name', async () => {
    const onPending = vi.fn();
    render(
      <Harness
        selectedDogs={['scout']}
        selections={[pick('scout', 'cNovB')]}
        existing={[{ dogId: 'willow', classId: 'cNovA', handler: 'Sam', handlerId: 'o1' }]}
        onPending={onPending}
        onAssign={vi.fn()}
      />
    );
    expect(onPending).toHaveBeenLastCalledWith(0, null);
  });

  it('keeps asking when the filed entry is the owner and the owner types their own name', async () => {
    const onPending = vi.fn();
    render(
      <Harness
        selectedDogs={['scout']}
        selections={[pick('scout', 'cNovB')]}
        existing={[{ dogId: 'willow', classId: 'cNovA' }]}
        onPending={onPending}
        onAssign={vi.fn()}
      />
    );
    await userEvent.type(screen.getByRole('textbox'), 'pat owner');
    expect(onPending).toHaveBeenLastCalledWith(1, expect.stringContaining('Who handles Scout?'));
  });

  it('drops a "decide at the show" choice when a handler is typed for the dog elsewhere', async () => {
    render(<StaleDeferralHarness onPending={vi.fn()} />);
    expect(screen.getByRole('checkbox')).toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Give Scout Sam' }));
    expect(screen.getByRole('checkbox')).not.toBeChecked();
  });

  it('drops the choice for a typed name that does not settle the question, and asks again', async () => {
    const onPending = vi.fn();
    render(<StaleDeferralHarness onPending={onPending} />);
    await userEvent.click(screen.getByRole('button', { name: 'Give Scout the other handler' }));
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    expect(screen.getByRole('textbox')).toBeEnabled();
    expect(onPending).toHaveBeenLastCalledWith(1, expect.stringContaining('Who handles Scout?'));
  });
});

function StaleDeferralHarness({
  onPending,
}: {
  onPending: (count: number, question?: string | null) => void;
}) {
  const [assignments, setAssignments] = useState<Record<string, HandlerInfo>>({
    'willow|cNovA': owner,
    'scout|cNovA': owner,
  });
  const [deferred, setDeferred] = useState<string[]>(['scout+willow>scout']);
  return (
    <>
      <button
        type="button"
        onClick={() =>
          setAssignments(prev => ({
            ...prev,
            'scout|cNovA': { handlerId: '', handlerName: 'Sam', isOwner: false },
          }))
        }
      >
        Give Scout Sam
      </button>
      <button
        type="button"
        onClick={() =>
          setAssignments(prev => ({
            ...prev,
            'scout|cNovA': { handlerId: '', handlerName: 'Pat Owner', isOwner: false },
          }))
        }
      >
        Give Scout the other handler
      </button>
      <HandlerClashSection
        selectedDogs={['willow', 'scout']}
        classSelections={[pick('willow', 'cNovA'), pick('scout', 'cNovA')]}
        existingEntries={[]}
        handlerAssignments={assignments}
        onHandlerAssignmentChange={setAssignments}
        deferredPairKeys={deferred}
        onDeferredChange={setDeferred}
        onPendingChange={onPending}
      />
    </>
  );
}
