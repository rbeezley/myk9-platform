/**
 * MYK9-2571: the secretary's request line names the fee difference by the same
 * helper the exhibitor's Change class sheet reads. Display only.
 */
import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { MoveUpRequestsTab } from './MoveUpRequestsTab';

const mocks = vi.hoisted(() => ({
  capacity: vi.fn(),
  details: vi.fn(),
  names: vi.fn(),
  show: vi.fn(),
  junior: vi.fn(),
  requests: vi.fn(),
}));

const REQUEST = vi.hoisted(() => ({
  id: 'req-1',
  class_id: 'class-novice',
  trial_id: 'trial-1',
  entry_status: 'move-up-requested',
  jump_height: null,
  special_requests: null,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  handler: 'Alice',
  armband: '1',
  is_day_of_show: false as boolean | null,
  moved_from_entry_id: null,
  dog: { id: 'dog-1', name: 'Scout', call_name: 'Scout' },
  class: { id: 'class-novice', name: 'Container Novice A', class_number: '1', trial_id: 'trial-1' },
}));

vi.mock('@/services/database/day-of-operations', () => ({
  getPendingMoveUpRequests: (...args: unknown[]) => mocks.requests(...args),
  getClassesWithCapacity: (...args: unknown[]) => mocks.capacity(...args),
}));
vi.mock('@/services/show-day/requestManagement', () => ({
  acceptClassChangeRequestReplicated: vi.fn(),
  approveMoveUpRequestReplicated: vi.fn(),
  denyMoveUpRequestReplicated: vi.fn(),
}));
vi.mock('@/services/database/entries/classChangeRequests', async importActual => ({
  ...(await importActual<typeof import('@/services/database/entries/classChangeRequests')>()),
  getClassChangeRequestDetails: mocks.details,
  getRequestedClassesByIds: mocks.names,
  getEntriesJuniorFeeDeclared: mocks.junior,
}));
vi.mock('@/services/database/trials', () => ({
  getTrialsByShow: vi.fn().mockResolvedValue({ data: [], error: null }),
}));
vi.mock('@/services/replication', async importActual => ({
  ...(await importActual<typeof import('@/services/replication')>()),
  replicatedShowsTable: { getShowById: (...args: unknown[]) => mocks.show(...args) },
}));

function capacityRow(id: string, entryFee: number | null) {
  return {
    id,
    name: id,
    class_number: null,
    max_entries: 12,
    trial_id: 'trial-1',
    accepted_count: 4,
    available_spots: 8,
    element: 'Container',
    level: 'Novice',
    section: 'A',
    entry_fee: entryFee,
  };
}

function asksFor(targetClassId: string) {
  mocks.details.mockResolvedValue({
    'req-1': { entryId: 'req-1', targetClassId, reason: 'finished_level', requestedAt: null },
  });
  mocks.names.mockResolvedValue({ [targetClassId]: { name: 'Target', trialId: 'trial-1' } });
}

beforeEach(() => {
  vi.clearAllMocks();
  // $25 pre-entry, $20 day-of, $15 junior.
  mocks.show.mockResolvedValue({
    id: 'show-1',
    preEntryFee: 25,
    dayOfShowFee: 20,
    juniorHandlerFee: 15,
  });
  mocks.requests.mockResolvedValue({ data: [REQUEST], error: null });
  mocks.junior.mockResolvedValue({ 'req-1': false });
  mocks.capacity.mockResolvedValue({
    data: [
      capacityRow('class-novice', null),
      capacityRow('class-dear', 40),
      capacityRow('class-cheap', 20),
      capacityRow('class-same', 25),
    ],
    error: null,
  });
});

describe('MoveUpRequestsTab fee difference', () => {
  it.each([
    ['a dearer class', 'class-dear', 'Exhibitor owes the club $15.00'],
    ['a cheaper class', 'class-cheap', 'The club owes the exhibitor $5.00'],
  ])('names the difference for %s', async (_label, target, sentence) => {
    asksFor(target);
    render(<MoveUpRequestsTab showId="show-1" />);
    expect(await screen.findByTestId('class-change-target-facts')).toHaveTextContent(sentence);
  });

  it("prices both classes by a day-of entry's own tier", async () => {
    // Paid $20 day-of in the show-priced class; the $40 class charges $40.
    mocks.requests.mockResolvedValue({ data: [{ ...REQUEST, is_day_of_show: true }], error: null });
    asksFor('class-dear');
    render(<MoveUpRequestsTab showId="show-1" />);
    expect(await screen.findByTestId('class-change-target-facts')).toHaveTextContent(
      'Exhibitor owes the club $20.00'
    );
  });

  it.each([
    ['the day-of flag is unknown', { ...REQUEST, is_day_of_show: null }, { 'req-1': false }],
    ['the junior fee was declared', REQUEST, { 'req-1': true }],
    ['the junior declaration could not be read', REQUEST, {}],
  ])('says nothing when %s', async (_label, request, junior) => {
    mocks.requests.mockResolvedValue({ data: [request], error: null });
    mocks.junior.mockResolvedValue(junior);
    asksFor('class-dear');
    render(<MoveUpRequestsTab showId="show-1" />);
    const facts = await screen.findByTestId('class-change-target-facts');
    expect(facts).toHaveTextContent('4 of 12 entered');
    expect(facts).not.toHaveTextContent(/owes/);
  });

  it('says nothing when the fees match', async () => {
    asksFor('class-same');
    render(<MoveUpRequestsTab showId="show-1" />);
    const facts = await screen.findByTestId('class-change-target-facts');
    expect(facts).toHaveTextContent('4 of 12 entered');
    expect(facts).not.toHaveTextContent(/owes/);
  });

  it("says nothing, never $0, when the show's fee is unknown", async () => {
    mocks.show.mockResolvedValue(null);
    asksFor('class-dear');
    render(<MoveUpRequestsTab showId="show-1" />);
    const facts = await screen.findByTestId('class-change-target-facts');
    expect(facts).toHaveTextContent('4 of 12 entered');
    expect(facts).not.toHaveTextContent(/owes|\$0/);
  });
});
