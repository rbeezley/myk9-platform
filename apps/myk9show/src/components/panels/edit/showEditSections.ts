import {
  Calendar,
  CalendarDays,
  DollarSign,
  FileText,
  ListChecks,
  ListOrdered,
  MapPin,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  DEFAULT_SHOW_EDIT_TAB,
  SHOW_EDIT_FOCUS_TARGETS,
  type ShowEditFocus,
  type ShowEditTab,
} from '@/components/shows/showEditRoutes';
import type { PanelSectionItem } from './sections/PanelSections';
import type { SectionRequest } from './sections/usePanelSections';

/** The Edit show sections, in page order. Ids match `SHOW_EDIT_TABS` (showEditRoutes.ts). */
export const SHOW_EDIT_SECTIONS: readonly PanelSectionItem<ShowEditTab>[] = [
  { id: 'basic', label: 'Basic Info', icon: Calendar },
  { id: 'trials', label: 'Trials & dates', icon: CalendarDays },
  { id: 'personnel', label: 'Officials', icon: Users },
  { id: 'judges', label: 'Judges', icon: UserCheck },
  { id: 'fees', label: 'Fees', icon: DollarSign },
  { id: 'limits', label: 'Entry limits', icon: ListChecks },
  { id: 'venue', label: 'Venue, rules & features', icon: MapPin },
  { id: 'waitlist', label: 'Waitlist & draw', icon: ListOrdered },
  { id: 'premium', label: 'Premium', icon: FileText },
];

/** The section each deep-linked control lives in. */
const FOCUS_SECTION: Record<ShowEditFocus, ShowEditTab> = {
  'entry-dates': 'basic',
  'own-premium': 'premium',
  'day-of-entries': 'venue',
  'show-entry-limit': 'limits',
  'judge-limits': 'limits',
};

/** The jump a deep link asks for; none when it names nothing below the top of the page. */
export function showEditSectionRequest(
  tab: ShowEditTab = DEFAULT_SHOW_EDIT_TAB,
  focus: ShowEditFocus | null = null
): SectionRequest<ShowEditTab> | null {
  if (focus) return { section: FOCUS_SECTION[focus], targetId: SHOW_EDIT_FOCUS_TARGETS[focus] };
  return tab === DEFAULT_SHOW_EDIT_TAB ? null : { section: tab };
}
