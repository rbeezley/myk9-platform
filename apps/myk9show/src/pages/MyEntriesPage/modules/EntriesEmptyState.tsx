/**
 * Empty state for the My Shows entries list. My Shows has no filters since
 * MYK9-3433, so there is one empty state: nothing entered yet. The first-run
 * zero state (`FirstRunZeroState` in `index.tsx`) usually answers first; this
 * covers the paths that reach the list with nothing to show.
 *
 * @module MyEntriesPage/modules/EntriesEmptyState
 */

import React from 'react';
import { Calendar } from 'lucide-react';
import { EmptyState } from '@/components/common/EmptyState';

export const EntriesEmptyState: React.FC = () => (
  <EmptyState
    icon={Calendar}
    title="No entries yet"
    description="You haven't entered any shows yet. Find one to get started."
    action={{ label: 'Browse All Shows', href: '/shows' }}
    size="sm"
  />
);

export default EntriesEmptyState;
