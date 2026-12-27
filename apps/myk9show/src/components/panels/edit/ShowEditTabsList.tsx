import {
  Calendar,
  Users,
  UserCheck,
  DollarSign,
  FileText,
  ListOrdered,
  MapPin,
} from 'lucide-react';
import { TabsList, TabsTrigger } from '@/components/ui/tabs';

const TRIGGER_CLASS = 'shrink-0 gap-2 rounded-lg transition-all duration-300';

/** The Edit show tab strip. Values must match `SHOW_EDIT_TABS` (showEditRoutes.ts). */
export function ShowEditTabsList() {
  return (
    <TabsList className="flex w-full justify-start overflow-x-auto bg-transparent bg-gradient-to-r from-muted/50 to-muted/30 border border-border/30 rounded-xl p-1 transition-all duration-300 ease-out">
      <TabsTrigger value="basic" className={TRIGGER_CLASS}>
        <Calendar className="h-4 w-4" />
        Basic Info
      </TabsTrigger>
      <TabsTrigger value="personnel" className={TRIGGER_CLASS}>
        <Users className="h-4 w-4" />
        Officials
      </TabsTrigger>
      <TabsTrigger value="judges" className={TRIGGER_CLASS}>
        <UserCheck className="h-4 w-4" />
        Judges
      </TabsTrigger>
      <TabsTrigger value="fees" className={TRIGGER_CLASS}>
        <DollarSign className="h-4 w-4" />
        Fees &amp; limits
      </TabsTrigger>
      <TabsTrigger value="venue" className={TRIGGER_CLASS}>
        <MapPin className="h-4 w-4" />
        Venue &amp; policies
      </TabsTrigger>
      <TabsTrigger value="waitlist" className={TRIGGER_CLASS}>
        <ListOrdered className="h-4 w-4" />
        Waitlist &amp; draw
      </TabsTrigger>
      <TabsTrigger value="premium" className={TRIGGER_CLASS}>
        <FileText className="h-4 w-4" />
        Premium
      </TabsTrigger>
    </TabsList>
  );
}
