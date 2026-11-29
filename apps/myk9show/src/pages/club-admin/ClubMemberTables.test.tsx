import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { MembersTable } from './ClubMemberTables';
import { TYPE_BADGE_CLASSES, STATUS_BADGE_CLASSES } from './ClubMemberDialogs';
import type { ClubMember, ClubOfficer } from '@/types/club-membership-types';
import { memberRow, noopRoleActions } from './__tests__/clubPersonRowFixtures';

const baseMember: ClubMember = {
  id: 'm1',
  clubId: 'c1',
  personId: 'p1',
  personName: 'Ada Lovelace',
  personEmail: 'ada@example.com',
  membershipType: 'full',
  membershipStatus: 'active',
  joinedDate: '2024-01-15',
} as ClubMember;

const baseOfficer: ClubOfficer = {
  id: 'o1',
  clubId: 'c1',
  personId: 'p2',
  personName: 'Grace Hopper',
  personEmail: 'grace@example.com',
  position: 'president',
} as ClubOfficer;

const noop = () => {};

describe('MembersTable', () => {
  it('renders a member row with name and email', () => {
    render(
      <MembersTable
        rows={[memberRow(baseMember)]}
        roleActions={noopRoleActions}
        searchQuery=""
        onAddMember={noop}
        onChangeType={noop}
        onChangeStatus={noop}
        onRemove={noop}
        onToggleShowAccess={noop}
      />
    );
    expect(screen.getByText('Ada Lovelace')).toBeInTheDocument();
    expect(screen.getByText('ada@example.com')).toBeInTheDocument();
  });

  it('shows the Show secretary badge when the member has show access', () => {
    render(
      <MembersTable
        rows={[memberRow(baseMember, { isShowSecretary: true })]}
        roleActions={noopRoleActions}
        searchQuery=""
        onAddMember={noop}
        onChangeType={noop}
        onChangeStatus={noop}
        onRemove={noop}
        onToggleShowAccess={noop}
      />
    );
    expect(screen.getByText('Show secretary')).toBeInTheDocument();
  });

  it('renders the empty state with an Add Member CTA when there are no members', () => {
    render(
      <MembersTable
        rows={[]}
        roleActions={noopRoleActions}
        searchQuery=""
        onAddMember={noop}
        onChangeType={noop}
        onChangeStatus={noop}
        onRemove={noop}
        onToggleShowAccess={noop}
      />
    );
    expect(screen.getByText('No Members Yet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /add member/i })).toBeInTheDocument();
  });

  it('renders the search-empty state without the Add Member CTA', () => {
    render(
      <MembersTable
        rows={[]}
        roleActions={noopRoleActions}
        searchQuery="zzz"
        onAddMember={noop}
        onChangeType={noop}
        onChangeStatus={noop}
        onRemove={noop}
        onToggleShowAccess={noop}
      />
    );
    expect(screen.getByText('No Members Found')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /add member/i })).not.toBeInTheDocument();
  });

  it('uses a plain ASCII hyphen (no em dash) for a missing email', () => {
    render(
      <MembersTable
        rows={[memberRow({ ...baseMember, personEmail: undefined })]}
        roleActions={noopRoleActions}
        searchQuery=""
        onAddMember={noop}
        onChangeType={noop}
        onChangeStatus={noop}
        onRemove={noop}
        onToggleShowAccess={noop}
      />
    );
    // ASCII hyphen, never the em dash banned in UI copy.
    expect(screen.getAllByText('-').length).toBeGreaterThan(0);
    expect(screen.queryByText('—')).not.toBeInTheDocument();
  });
});

describe('MembersTable officer rows (the old Officers table, MYK9-2364)', () => {
  const typedOfficerRow = {
    ...memberRow(baseMember),
    key: 'officer:o1',
    personId: null,
    member: null,
    name: 'Grace Hopper',
    email: null,
    officerTitles: [baseOfficer],
  };

  it('renders an officer as a name with a title badge and a 44px-floor action button', () => {
    render(
      <MembersTable
        rows={[typedOfficerRow]}
        roleActions={noopRoleActions}
        searchQuery=""
        onAddMember={noop}
        onChangeType={noop}
        onChangeStatus={noop}
        onRemove={noop}
        onToggleShowAccess={noop}
      />
    );
    expect(screen.getByText('Grace Hopper')).toBeInTheDocument();
    expect(screen.getByText('President')).toBeInTheDocument();
    expect(screen.getByText('Not a club member')).toBeInTheDocument();
    const actions = screen.getByRole('button', { name: 'Actions for Grace Hopper' });
    expect(actions.className).toContain('h-11');
    expect(actions.className).toContain('w-11');
  });

  it('shows a title badge a person holds next to the Show secretary badge', () => {
    render(
      <MembersTable
        rows={[memberRow(baseMember, { isShowSecretary: true, officerTitles: [baseOfficer] })]}
        roleActions={noopRoleActions}
        searchQuery=""
        onAddMember={noop}
        onChangeType={noop}
        onChangeStatus={noop}
        onRemove={noop}
        onToggleShowAccess={noop}
      />
    );
    expect(screen.getByText('Show secretary')).toBeInTheDocument();
    expect(screen.getByText('President')).toBeInTheDocument();
  });
});

describe('membership badge tokens', () => {
  const ALL = [...Object.values(TYPE_BADGE_CLASSES), ...Object.values(STATUS_BADGE_CLASSES)];

  it('maps every badge to a semantic token class (no raw palette)', () => {
    ALL.forEach(cls => {
      // Must use semantic tokens, never raw Tailwind palette shades. The
      // --chip-* pairs count: they are design-system tokens with a defined
      // value in each theme, which is what this rule is protecting.
      expect(cls).not.toMatch(/-(400|500|600|700|800|900|950)\b/);
      expect(cls).toMatch(/(info|warning|success|destructive|--chip-)/);
    });
  });

  it('pins a hover background on every inline Badge in the tables too', () => {
    // This assertion previously covered only the constant maps - the set that
    // had already been fixed - so it passed vacuously while two inline badges
    // in this very file still inherited hover:bg-primary/80.
    const source = readFileSync(resolve(__dirname, 'ClubMemberTables.tsx'), 'utf8');
    const inlineBadges =
      source.match(
        /<Badge\s+(?:key=\{[^}]*\}\s+)?(?:title=\{[^}]*\}\s+)?className=(?:"[^"]*"|\{`[^`]*`\})/g
      ) ?? [];
    expect(inlineBadges.length).toBeGreaterThan(0);
    inlineBadges.forEach(tag => {
      expect(tag).toMatch(/hover:bg-/);
    });
  });

  it('pins a hover background on every badge', () => {
    // Badge's default variant carries hover:bg-primary/80, and tailwind-merge
    // does NOT drop it when a className overrides the base bg-*. Without an
    // explicit hover here, hovering any chip repaints it solid clay while
    // keeping the semantic text colour - 1.15:1 to 2.58:1 depending on chip.
    ALL.forEach(cls => {
      expect(cls).toMatch(/hover:bg-/);
    });
  });

  it('does not key a membership category to the user-selectable accent', () => {
    // bg-primary/10 + text-primary measures 4.13:1 on Dusk and 3.91:1 on
    // Heather in dark mode - below AA. A category must not be legible for some
    // accent choices and not others.
    Object.values(TYPE_BADGE_CLASSES).forEach(cls => {
      expect(cls).not.toMatch(/text-primary\b/);
    });
  });
});
