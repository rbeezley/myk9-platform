import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { useCanEditPerson } from '@/hooks/queries/useCanEditPerson';
import {
  PERSON_HAS_SIGN_IN_TEXT,
  PERSON_NOT_YOURS_TEXT,
} from '@/components/users/PersonEditRefusedNote';
import type { User } from '@/types/dog-types';
import { QuickCreateSteps } from './QuickCreateSteps';

vi.mock('@/hooks/queries/useCanEditPerson', () => ({ useCanEditPerson: vi.fn() }));

const renderStep = (person: Partial<User>) =>
  render(
    <QuickCreateSteps
      flowState={{
        step: 'exhibitor',
        exhibitor: { id: 'p1', firstName: 'Ada', lastName: 'Lane', ...person } as User,
        dogs: [],
        exhibitorPendingMutationIds: [],
        isComplete: false,
      }}
      mode="single"
      onOpenPersonForm={vi.fn()}
      onEditPerson={vi.fn()}
      personIsExisting
      onOpenDogForm={vi.fn()}
      existingDogIds={new Set()}
      onEditDog={vi.fn()}
      onRemoveDog={vi.fn()}
    />
  );

describe('QuickCreateSteps when the person cannot be edited', () => {
  beforeEach(() => {
    vi.mocked(useCanEditPerson).mockReturnValue(false);
  });

  it('says an account holder corrects their own details', () => {
    renderStep({ user_id: 'auth-1' });
    expect(screen.getByText(PERSON_HAS_SIGN_IN_TEXT)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit Details' })).not.toBeInTheDocument();
  });

  it('says who may edit a person with no sign-in', () => {
    renderStep({});
    expect(screen.getByText(PERSON_NOT_YOURS_TEXT)).toBeInTheDocument();
  });

  it('offers Edit Details and no reason when the server allows it', () => {
    vi.mocked(useCanEditPerson).mockReturnValue(true);
    renderStep({ user_id: 'auth-1' });
    expect(screen.getByRole('button', { name: 'Edit Details' })).toBeInTheDocument();
    expect(screen.queryByTestId('person-edit-refused')).not.toBeInTheDocument();
  });
});
