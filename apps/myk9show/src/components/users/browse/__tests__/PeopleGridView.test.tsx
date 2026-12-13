import { describe, it, expect } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { PeopleGridView } from '../PeopleGridView';
import type { User } from '@/types/user-types';

const person = (over: Partial<User>) =>
  ({ id: 'p1', firstName: 'Ada', lastName: 'Lovelace', roles: [], ...over }) as unknown as User;

describe('PeopleGridView location', () => {
  it('shows city and state together', () => {
    render(<PeopleGridView people={[person({ city: 'Topeka', state: 'KS' })]} />);
    expect(screen.getByText('Topeka, KS')).toBeInTheDocument();
  });

  it('shows a lone city or state without a stray comma', () => {
    const { unmount } = render(<PeopleGridView people={[person({ city: 'Topeka' })]} />);
    expect(screen.getByText('Topeka')).toBeInTheDocument();
    unmount();
    render(<PeopleGridView people={[person({ state: 'KS' })]} />);
    expect(screen.getByText('KS')).toBeInTheDocument();
  });

  it('shows no location row when neither is known', () => {
    const { container } = render(<PeopleGridView people={[person({})]} />);
    expect(container.querySelector('.lucide-map-pin')).toBeNull();
  });
});
