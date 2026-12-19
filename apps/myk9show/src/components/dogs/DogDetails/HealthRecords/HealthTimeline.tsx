import { useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import {
  Calendar,
  Heart,
  Pill,
  Shield,
  Stethoscope,
  FileText,
  Filter,
  LayoutGrid,
  List,
  Download,
  Upload,
  AlertTriangle,
  CheckCircle,
  Plus,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useElementWidth } from '@/hooks/useElementWidth';
import { downloadFile, exportToCSV } from '@/lib/export';
import { ListFilterBar, ListResultLine } from '@/components/list-toolkit';
import type { HealthImportOutcome, ParsedHealthImportRow } from './healthImport';
import { HealthImportDialog } from './HealthImportDialog';
import {
  filterHealthEvents,
  hasActiveHealthTimelineFilters,
  type HealthTimelineFilters,
} from './HealthTimeline.filters';
import { buildHealthTimelineFilterFields } from './HealthTimeline.filterFields';
import { HealthTimelineEvent } from './HealthTimelineEvent';
import { countLabel } from '@/utils/pluralize';

export interface HealthEvent {
  id: string;
  recordId?: string;
  recordType?:
    'vaccination' | 'medication' | 'allergy' | 'vet_visit' | 'ofa_screening' | 'genetic_screening';
  type: 'vaccination' | 'vet_visit' | 'medication' | 'allergy' | 'surgery' | 'checkup';
  title: string;
  description?: string | undefined;
  date: Date;
  vetName?: string | undefined;
  clinic?: string | undefined;
  cost?: number | undefined;
  status: 'completed' | 'scheduled' | 'overdue';
  attachments?: HealthAttachment[] | undefined;
  notes?: string | undefined;
  expiration?: Date | undefined;
}

interface HealthAttachment {
  id: string;
  name: string;
  type: 'image' | 'document' | 'lab_result';
  url: string;
  uploadedAt: Date;
  size?: number;
}

interface HealthTimelineProps {
  dogId: string;
  events: HealthEvent[];
  onEventClick?: (event: HealthEvent) => void;
  onAddEvent?: () => void;
  onDeleteEvent?: (event: HealthEvent) => void;
  onImportRecords?:
    ((records: ParsedHealthImportRow[]) => Promise<HealthImportOutcome>) | undefined;
  vaccinationsOnly?: boolean;
  readOnly?: boolean;
}

const eventTypeConfig = {
  vaccination: {
    icon: Shield,
    color: 'bg-green-500',
    label: 'Vaccination',
  },
  vet_visit: {
    icon: Stethoscope,
    color: 'bg-blue-500',
    label: 'Vet Visit',
  },
  medication: {
    icon: Pill,
    color: 'bg-purple-500',
    label: 'Medication',
  },
  allergy: {
    icon: AlertTriangle,
    color: 'bg-red-500',
    label: 'Allergy',
  },
  surgery: {
    icon: Heart,
    color: 'bg-orange-500',
    label: 'Surgery',
  },
  checkup: {
    icon: CheckCircle,
    color: 'bg-cyan-500',
    label: 'Checkup',
  },
};

// Fallback for an unrecognized event type (e.g. a DB enum value added ahead of
// the frontend) so lookups degrade gracefully instead of throwing.
const defaultEventTypeConfig = {
  icon: FileText,
  color: 'bg-gray-500',
  label: 'Other',
};

const exportColumns = [
  'Date',
  'Type',
  'Title',
  'Status',
  'Description',
  'Veterinarian',
  'Clinic',
  'Cost',
  'Expiration Date',
  'Notes',
  'Attachments',
] as const;

const getStatusBadge = (status: string, expiration?: Date) => {
  if (status === 'overdue' || (expiration && expiration < new Date())) {
    return <Badge variant="destructive">Overdue</Badge>;
  }
  if (status === 'scheduled') {
    return <Badge variant="secondary">Scheduled</Badge>;
  }
  return <Badge variant="default">Completed</Badge>;
};

export function HealthTimeline({
  dogId,
  events,
  onEventClick,
  onAddEvent,
  onDeleteEvent,
  onImportRecords,
  vaccinationsOnly = false,
  readOnly = false,
}: HealthTimelineProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [filterType, setFilterType] = useState<string>(vaccinationsOnly ? 'vaccination' : 'all');
  const [viewMode, setViewMode] = useState<'timeline' | 'grid'>('timeline');
  const [isImportOpen, setIsImportOpen] = useState(false);
  // Container width (not viewport width) drives reflow: the Dog Details
  // main column can be narrow even at desktop viewport sizes when a sidebar
  // is open, so sm:/md: breakpoints alone would under- or over-wrap here.
  const { ref: containerRef, width: containerWidth } = useElementWidth<HTMLDivElement>();
  const isNarrow = containerWidth !== null && containerWidth < 480;

  const activeFilters: HealthTimelineFilters = useMemo(
    () => ({ searchTerm, filterType }),
    [searchTerm, filterType]
  );
  const baselineFilterType = vaccinationsOnly ? 'vaccination' : 'all';
  const filtersActive = hasActiveHealthTimelineFilters(activeFilters, baselineFilterType);

  const clearFilters = () => {
    setSearchTerm('');
    setFilterType(vaccinationsOnly ? 'vaccination' : 'all');
  };

  const handleFilterFieldChange = (patch: Partial<HealthTimelineFilters>) => {
    if ('filterType' in patch && patch.filterType !== undefined) setFilterType(patch.filterType);
  };

  const filterFields = buildHealthTimelineFilterFields({
    filters: activeFilters,
    eventTypeOptions: Object.entries(eventTypeConfig).map(([key, config]) => ({
      value: key,
      label: config.label,
    })),
    vaccinationsOnly,
    onChange: handleFilterFieldChange,
  });
  // The whole set the filters narrow: in vaccinations-only mode that is the
  // vaccinations, not every record on the dog.
  const wholeSet = vaccinationsOnly
    ? events.filter(event => event.type === 'vaccination').length
    : events.length;

  const filteredEvents = useMemo(() => {
    return filterHealthEvents(events, activeFilters).sort(
      (a, b) => b.date.getTime() - a.date.getTime()
    );
  }, [events, activeFilters]);

  const eventsByYear = useMemo(() => {
    const grouped: Record<number, HealthEvent[]> = {};
    filteredEvents.forEach(event => {
      const year = event.date.getFullYear();
      if (!grouped[year]) {
        grouped[year] = [];
      }
      grouped[year].push(event);
    });
    return grouped;
  }, [filteredEvents]);

  const years = Object.keys(eventsByYear)
    .map(Number)
    .sort((a, b) => b - a);

  const getExportFilename = () => {
    const today = new Date().toISOString().split('T')[0];
    return `${dogId}-health-timeline-${today}`;
  };

  const handleExportTimeline = () => {
    const filename = getExportFilename();

    if (events.length === 0) {
      const headers = exportColumns.map(column => `"${column}"`).join(',');
      downloadFile(headers, `${filename}.csv`, 'text/csv');
      return;
    }

    const exportRows = events
      .slice()
      .sort((a, b) => b.date.getTime() - a.date.getTime())
      .map(event => ({
        Date: event.date,
        Type: (eventTypeConfig[event.type] ?? defaultEventTypeConfig).label,
        Title: event.title,
        Status: event.status.charAt(0).toUpperCase() + event.status.slice(1),
        Description: event.description || '',
        Veterinarian: event.vetName || '',
        Clinic: event.clinic || '',
        Cost: event.cost ?? '',
        'Expiration Date': event.expiration || '',
        Notes: event.notes || '',
        Attachments: event.attachments?.map(attachment => attachment.name).join('; ') || '',
      }));

    exportToCSV(exportRows, filename, { dateFormat: 'YYYY-MM-DD' });
  };

  return (
    <div ref={containerRef} className="space-y-6" data-testid="health-timeline-container">
      {/* Header Controls */}
      <div
        data-testid="health-timeline-header"
        className={cn(
          'flex flex-wrap gap-3',
          isNarrow ? 'flex-col items-stretch' : 'items-center justify-between'
        )}
      >
        <div className="flex items-center gap-2">
          <Heart className="h-5 w-5" />
          <h2 className="text-xl font-semibold">Health Timeline</h2>
        </div>

        {!vaccinationsOnly && (
          <div className={cn('flex flex-wrap gap-2', isNarrow && 'w-full')}>
            {!readOnly && (
              <Button
                variant="outline"
                size="sm"
                className={cn(isNarrow && 'flex-1')}
                onClick={() => setIsImportOpen(true)}
              >
                <Upload className="h-4 w-4 mr-2" />
                Import Records
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              className={cn(isNarrow && 'flex-1')}
              onClick={handleExportTimeline}
            >
              <Download className="h-4 w-4 mr-2" />
              Export Timeline
            </Button>
            {!readOnly && (
              <Button size="sm" className={cn(isNarrow && 'flex-1')} onClick={onAddEvent}>
                <Plus className="h-4 w-4" />
                Add Event
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Filters and Search */}
      <Card>
        <CardContent className="p-4">
          <div
            data-testid="health-timeline-filters"
            className={cn('flex flex-wrap items-start gap-2', isNarrow && 'flex-col items-stretch')}
          >
            <div className="min-w-0 flex-1">
              <ListFilterBar
                searchValue={searchTerm}
                onSearchChange={setSearchTerm}
                searchPlaceholder="Search health records..."
                fields={filterFields}
              />
            </div>

            <Button
              variant="outline"
              size="sm"
              className={cn('shrink-0', isNarrow && 'w-full')}
              onClick={() => setViewMode(viewMode === 'timeline' ? 'grid' : 'timeline')}
            >
              {viewMode === 'timeline' ? (
                <LayoutGrid className="mr-2 h-4 w-4" aria-hidden="true" />
              ) : (
                <List className="mr-2 h-4 w-4" aria-hidden="true" />
              )}
              {viewMode === 'timeline' ? 'Grid view' : 'Timeline view'}
            </Button>
          </div>
          <ListResultLine
            className="mt-3"
            shown={filteredEvents.length}
            total={wholeSet}
            noun={['health record', 'health records']}
            filtered={filtersActive}
            onShowAll={clearFilters}
          />
        </CardContent>
      </Card>

      {/* Timeline Content */}
      <AnimatePresence mode="wait">
        {viewMode === 'timeline' ? (
          <motion.div
            key="timeline"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="space-y-6"
          >
            {years.map(year => (
              <div key={year}>
                <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
                  <Calendar className="h-5 w-5" />
                  {year}
                  <Badge variant="outline">{countLabel(eventsByYear[year].length, 'event')}</Badge>
                </h3>
                <div className="space-y-6">
                  {eventsByYear[year].map((event, index) => (
                    <HealthTimelineEvent
                      key={event.id}
                      event={event}
                      config={eventTypeConfig[event.type] ?? defaultEventTypeConfig}
                      viewMode={viewMode}
                      getStatusBadge={getStatusBadge}
                      {...(onEventClick ? { onEventClick } : {})}
                      {...(onDeleteEvent ? { onDeleteEvent } : {})}
                      isLast={index === eventsByYear[year].length - 1}
                    />
                  ))}
                </div>
                {year !== years[years.length - 1] && <Separator className="my-8" />}
              </div>
            ))}
          </motion.div>
        ) : (
          <motion.div
            key="grid"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4"
          >
            {filteredEvents.map(event => (
              <HealthTimelineEvent
                key={event.id}
                event={event}
                config={eventTypeConfig[event.type] ?? defaultEventTypeConfig}
                viewMode={viewMode}
                getStatusBadge={getStatusBadge}
                {...(onEventClick ? { onEventClick } : {})}
                {...(onDeleteEvent ? { onDeleteEvent } : {})}
              />
            ))}
          </motion.div>
        )}
      </AnimatePresence>

      {filteredEvents.length === 0 && events.length > 0 && filtersActive && (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <Filter className="h-12 w-12 text-muted-foreground mb-4" />
            <h3 className="text-lg font-semibold mb-2">No records match your filters</h3>
            <p className="text-sm text-muted-foreground mb-4">
              This dog has {events.length} health record{events.length === 1 ? '' : 's'} — none
              match the current search, type, or year filter.
            </p>
            <Button onClick={clearFilters}>Clear filters</Button>
          </CardContent>
        </Card>
      )}

      {events.length === 0 && (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <Heart className="h-12 w-12 text-muted-foreground mb-4" />
            <h3 className="text-lg font-semibold mb-2">No Health Records Found</h3>
            <p className="text-sm text-muted-foreground mb-4">
              Start tracking your dog&apos;s health by adding the first record
            </p>
            {!readOnly && (
              <Button onClick={onAddEvent}>
                <Plus className="h-4 w-4" />
                Add Health Record
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      <HealthImportDialog
        open={isImportOpen}
        dogId={dogId}
        onOpenChange={setIsImportOpen}
        onImportRecords={onImportRecords}
      />
    </div>
  );
}
