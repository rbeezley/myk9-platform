import type { ReactNode } from 'react';
import { PageHeader } from '@/components/common/PageHeader';
import type { PrimaryTabDef } from '@/components/common/PrimaryTabs';
import { Badge } from '@/components/ui/badge';
import { TabsList, TabsTrigger } from '@/components/ui/tabs';

interface ShowsPageHeaderProps {
  /** A secretary or club admin: "Shows" with the tabs beside it. Else the exhibitor's header. */
  manager: boolean;
  tabs: PrimaryTabDef[];
  selectedTab: string;
  onTabChange: (tab: string) => void;
  actions: ReactNode;
}

/**
 * The Shows page's heading. A manager's tabs pick the set of shows, so they sit with the heading,
 * each with that set's count, and no breadcrumbs repeat them (MYK9-3562). Must render inside the
 * page's `Tabs` root when `manager` is set.
 */
export function ShowsPageHeader({
  manager,
  tabs,
  selectedTab,
  onTabChange,
  actions,
}: ShowsPageHeaderProps) {
  if (!manager) {
    // Exhibitors keep "Find Shows", matching the sidebar entry that leads them here (F6).
    const breadcrumbs = [
      { label: 'Find Shows', href: '/shows', onClick: () => onTabChange('all') },
    ];
    const current = selectedTab === 'all' ? undefined : tabs.find(tab => tab.id === selectedTab);
    if (current) breadcrumbs.push({ label: current.label, href: '#', onClick: () => {} });
    return (
      <PageHeader
        breadcrumbs={breadcrumbs}
        title="Find Shows"
        actions={actions}
        showTitle
        hideBreadcrumbOnPhone={selectedTab === 'all'}
      />
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-x-7 gap-y-2">
      <h1 className="text-2xl font-semibold text-foreground">Shows</h1>
      <TabsList
        aria-label="Which shows"
        className="w-auto max-w-full flex-wrap gap-x-4 rounded-none bg-transparent p-0"
      >
        {tabs.map(tab => (
          <TabsTrigger
            key={tab.id}
            value={tab.id}
            className="flex-none rounded-none border-b-2 border-transparent px-2 text-base hover:bg-transparent aria-selected:border-primary aria-selected:bg-transparent aria-selected:shadow-none"
          >
            {tab.label}
            {tab.count !== undefined && (
              <Badge
                variant="secondary"
                className="min-w-[20px] justify-center px-1.5 py-0 text-xs"
              >
                {tab.count}
              </Badge>
            )}
          </TabsTrigger>
        ))}
      </TabsList>
      <div className="ml-auto">{actions}</div>
    </div>
  );
}
