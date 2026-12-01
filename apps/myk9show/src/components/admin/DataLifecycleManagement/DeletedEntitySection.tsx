/**
 * Collapsible section for a single entity type in the trash view.
 * Lazily loads full records on first expand.
 */

import { useState, useCallback, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { ChevronRight, RefreshCw, RotateCcw, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { logger } from '@/services/LoggingService';
import { formatRelativeTime } from '@/lib/timeUtils';
import type { DeletedEntity, EntitySectionConfig, EntityType } from './types';
import { cn } from '@/lib/utils';
import { ALLOW_PERMANENT_DELETE } from './deletedItemsFlags';
import { matchesDeletedSearch } from './deletedEntitySearch';

interface DeletedEntitySectionProps {
  config: EntitySectionConfig;
  count: number;
  /** Mount expanded (and load the records), as the single-type view does. */
  defaultOpen?: boolean;
  actionVersion: number;
  isActionLoading: boolean;
  /** Search text from the page; narrows this section's rows by name, club or show. */
  query?: string;
  /** Rows this section shows for the current search; null while unloaded or unreadable. */
  onVisibleCount?: ((type: EntityType, count: number | null) => void) | undefined;
  onRestore: (entityId: string, entityName: string, entityType: EntityType) => void;
  /** Only used while permanent delete is switched on (deletedItemsFlags). */
  onDelete?: ((entityId: string, entityName: string, entityType: EntityType) => void) | undefined;
}

export function DeletedEntitySection({
  config,
  count,
  defaultOpen = false,
  actionVersion,
  isActionLoading,
  query = '',
  onVisibleCount,
  onRestore,
  onDelete,
}: DeletedEntitySectionProps) {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [items, setItems] = useState<DeletedEntity[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [hasFetched, setHasFetched] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  const Icon = config.icon;
  const { fetchDeleted } = config;

  // Only the newest read applies: a refetch after an action can overlap an earlier read
  // (a search's first load, Try again, a second quick action), and the older answer
  // must not land last and bring back a row that was just restored.
  const latestRequest = useRef(0);
  const loadItems = useCallback(async () => {
    const request = ++latestRequest.current;
    setIsLoading(true);
    try {
      const data = await fetchDeleted();
      if (request !== latestRequest.current) return;
      setItems(data);
      setLoadFailed(false);
      setHasFetched(true);
    } catch (error) {
      if (request !== latestRequest.current) return;
      // Not "none found": the read failed, and the page says so with Try again.
      logger.warn(`Failed to load deleted ${config.type} list`, 'trash', { error });
      setLoadFailed(true);
    } finally {
      if (request === latestRequest.current) setIsLoading(false);
    }
  }, [fetchDeleted, config.type]);

  const handleOpenChange = useCallback(
    (open: boolean) => {
      setIsOpen(open);
      if (open && !hasFetched) {
        loadItems();
      }
    },
    [hasFetched, loadItems]
  );

  const searching = query.trim() !== '';

  // A search needs every list loaded, so it opens and loads the sections itself.
  useEffect(() => {
    if ((defaultOpen || searching) && !hasFetched && !loadFailed) loadItems();
  }, [defaultOpen, searching, hasFetched, loadFailed, loadItems]);

  // Re-fetch every loaded section after a restore or delete: a restore can bring back
  // children too, and a row's club/show/class context can change with its parent.
  useEffect(() => {
    // A section still on its first read is refetched too, so that read cannot land last.
    if (actionVersion > 0 && (hasFetched || latestRequest.current > 0)) {
      loadItems();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionVersion]);

  const visibleItems = searching ? items.filter(item => matchesDeletedSearch(item, query)) : items;
  const open = isOpen || searching;
  const reportedCount = hasFetched && !loadFailed ? visibleItems.length : null;

  useEffect(() => {
    onVisibleCount?.(config.type, reportedCount);
  }, [onVisibleCount, config.type, reportedCount]);

  if (count === 0 && !open) return null;
  // A search hides the sections with no match, but never one that could not be read.
  if (searching && hasFetched && !loadFailed && visibleItems.length === 0) return null;

  return (
    <Collapsible open={open} onOpenChange={handleOpenChange}>
      <CollapsibleTrigger asChild>
        <button className="flex items-center gap-3 w-full p-3 rounded-lg hover:bg-muted/50 transition-colors text-left">
          <ChevronRight
            className={cn(
              'h-4 w-4 text-muted-foreground transition-transform',
              open && 'rotate-90'
            )}
          />
          <Icon className={cn('h-5 w-5', config.iconColor)} />
          <span className="font-medium">{config.label}</span>
          <Badge variant="secondary" className="ml-auto">
            {count}
          </Badge>
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="ml-12 space-y-2 pb-3">
          {isLoading ? (
            <p className="text-sm text-muted-foreground py-2">Loading...</p>
          ) : loadFailed ? (
            <div role="alert" className="flex items-center gap-3 py-2 text-sm">
              <span>Could not load deleted {config.label.toLowerCase()}.</span>
              <Button size="sm" variant="outline" onClick={() => loadItems()}>
                <RefreshCw className="h-3 w-3 mr-1" />
                Try again
              </Button>
            </div>
          ) : items.length === 0 ? (
            <p className="text-sm text-muted-foreground py-2">
              No deleted {config.label.toLowerCase()} found.
            </p>
          ) : (
            <>
              {visibleItems.map(item => (
                <div
                  key={item.id}
                  className="flex items-center justify-between p-3 bg-muted/30 rounded-lg border border-border"
                >
                  <div className="flex-1 min-w-0">
                    {config.recordHref?.(item) ? (
                      <Link
                        to={config.recordHref(item)!}
                        className="font-medium truncate block text-primary underline-offset-4 hover:underline"
                      >
                        {item.name}
                      </Link>
                    ) : (
                      <p className="font-medium truncate">{item.name}</p>
                    )}
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      {item.context && (
                        <>
                          <span>{item.context}</span>
                          <span>·</span>
                        </>
                      )}
                      <span>
                        Deleted{' '}
                        {item.deleted_at
                          ? formatRelativeTime(new Date(item.deleted_at))
                          : 'Unknown'}
                      </span>
                      {item.deleted_by_email && (
                        <>
                          <span>by</span>
                          <span>{item.deleted_by_email}</span>
                        </>
                      )}
                    </div>
                    {item.details?.map(line => (
                      <p key={line} className="mt-1 text-xs text-muted-foreground break-words">
                        {line}
                      </p>
                    ))}
                  </div>
                  <div className="flex gap-2 ml-3">
                    <Button
                      size="sm"
                      variant="outline"
                      className="!border-green-200/20 !bg-green-50/10 hover:!bg-green-50/20 !text-green-700 hover:!text-green-800"
                      onClick={() => onRestore(item.id, item.name, config.type)}
                      disabled={isActionLoading}
                    >
                      <RotateCcw className="h-3 w-3 mr-1" />
                      Restore
                    </Button>
                    {ALLOW_PERMANENT_DELETE && onDelete && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="!border-destructive/20 !bg-destructive/10 hover:!bg-destructive/10 !text-destructive hover:!text-destructive"
                        onClick={() => onDelete(item.id, item.name, config.type)}
                        disabled={isActionLoading}
                      >
                        <Trash2 className="h-3 w-3 mr-1" />
                        Delete
                      </Button>
                    )}
                  </div>
                </div>
              ))}
              <Button
                size="sm"
                variant="ghost"
                className="w-full text-muted-foreground"
                onClick={() => loadItems()}
                disabled={isLoading}
              >
                <RefreshCw className="h-3 w-3 mr-1" />
                Refresh
              </Button>
            </>
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
