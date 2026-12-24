import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import {
  PERSON_HAS_SIGN_IN_TEXT,
  PERSON_NOT_YOURS_TEXT,
} from '@/components/users/PersonEditRefusedNote';
import type { User } from '@/types/dog-types';
import HeroProfileCard from './HeroProfileCard';

const renderHero = (person: Partial<User>, onEditPhoto?: () => void) =>
  render(
    <HeroProfileCard
      person={{ id: 'p1', ...person } as User}
      firstName="Ada"
      lastName="Lane"
      fullName="Ada Lane"
      photo=""
      onEditPhoto={onEditPhoto}
    />
  );

describe('HeroProfileCard when the person cannot be edited', () => {
  it('says an account holder corrects their own details', () => {
    renderHero({ user_id: 'auth-1' });
    expect(screen.getByText(PERSON_HAS_SIGN_IN_TEXT)).toBeInTheDocument();
  });

  it('says who may edit a person with no sign-in', () => {
    renderHero({});
    expect(screen.getByText(PERSON_NOT_YOURS_TEXT)).toBeInTheDocument();
  });

  it('gives no reason when editing is offered, or on a removed person', () => {
    renderHero({ user_id: 'auth-1' }, vi.fn());
    renderHero({ deletedAt: '2026-01-01T00:00:00Z' });
    expect(screen.queryByTestId('person-edit-refused')).not.toBeInTheDocument();
  });
});
