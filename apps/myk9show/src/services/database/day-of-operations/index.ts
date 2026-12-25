// Authoritative data access module for day-of-show operations.
// All callers import from here — never from supabaseClient directly.

export type { MoveUpRequest, ClassWithCapacity } from './types';

export { getClassesWithCapacity, searchDogs } from './entries';

export { getMoveUpEligibleEntries, getPendingMoveUpRequests } from './move-up';

export { getPullableEntries, getPulledEntries } from './scratch';
