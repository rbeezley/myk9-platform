/**
 * Day-of Operations Types
 *
 * Shared interfaces for day-of-show operations:
 * - Move-up requests
 * - Pull records (show-day pulls — offline-first, no refund state)
 * - Class capacity tracking
 */

export interface DayOfEntryDogOwner {
  id: string;
  first_name: string | null;
  last_name: string | null;
}

export interface MoveUpRequest {
  id: string;
  fromClassId: string;
  toClassId: string;
  status: 'pending' | 'approved' | 'denied';
  reason?: string;
  created_at: string;
  handler: string | null;
  armband: string | null;
  dog: {
    id: string;
    name: string;
    call_name: string | null;
  } | null;
  fromClass: {
    id: string;
    name: string;
    class_number: string | null;
  } | null;
  toClass: {
    id: string;
    name: string;
    class_number: string | null;
    max_entries: number | null;
  } | null;
}

export interface ClassWithCapacity {
  id: string;
  name: string;
  class_number: string | null;
  max_entries: number | null;
  trial_id: string;
  accepted_count: number;
  available_spots: number;
  /** Spots left in the trial under its own limit (MYK9-3672); null when it has none. */
  trial_available_spots?: number | null;
  // Structured class identity — used to constrain move-up targets to the same
  // element and a strictly higher level (see getAvailableMoveUpTargets).
  element: string | null;
  level: string | null;
  section: string | null;
}
