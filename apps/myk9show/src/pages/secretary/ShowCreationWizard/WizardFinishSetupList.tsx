import React from 'react';
import { ChevronRight } from 'lucide-react';
import {
  getShowEditHref,
  getShowWaitlistSettingsHref,
  type ShowEditTab,
} from '@/components/shows/showEditRoutes';
import { getAccessCodesHref } from '@/components/shows/about/ShowAboutAccessCodesLink';
import { Badge } from '@/components/ui/badge';

interface FinishSetupItem {
  key: string;
  label: string;
  detail: string;
  blocksOpening: boolean;
  href: (showId: string) => string;
}

/**
 * Where each setting is finished. Links only (MYK9-3269): every row opens the Edit show tab that
 * already owns the setting, so nothing here duplicates a form. Premium is first because it is the
 * only item that blocks opening entries; the rest are optional.
 */
export const FINISH_SETUP_ITEMS: readonly FinishSetupItem[] = [
  {
    key: 'premium',
    label: 'Premium list',
    detail: 'Publish the premium list exhibitors read before they enter.',
    blocksOpening: true,
    href: id => getShowEditHref(id, 'premium' satisfies ShowEditTab),
  },
  {
    key: 'waitlist',
    label: 'Waitlist & draw',
    detail: 'How entries are accepted, and how the waitlist works.',
    blocksOpening: false,
    href: getShowWaitlistSettingsHref,
  },
  {
    key: 'venue',
    label: 'Venue, rules & features',
    detail: 'Venue details, day-of entries and show rules.',
    blocksOpening: false,
    href: id => getShowEditHref(id, 'venue'),
  },
  {
    key: 'basic',
    label: 'Note to exhibitors',
    detail: 'Anything exhibitors should read first, on Basic Info.',
    blocksOpening: false,
    href: id => getShowEditHref(id, 'basic'),
  },
  {
    key: 'access-codes',
    label: 'Access codes',
    detail: 'Copy or regenerate the codes for judges and stewards.',
    blocksOpening: false,
    href: getAccessCodesHref,
  },
];

interface WizardFinishSetupListProps {
  showId: string;
  /** Leaves the wizard for the row's page (the wizard's own state is cleared first). */
  onOpen: (href: string) => void;
}

/** The short "finish setup" list on the Show Created screen. */
export const WizardFinishSetupList: React.FC<WizardFinishSetupListProps> = ({ showId, onOpen }) => (
  <section aria-labelledby="finish-setup-heading" className="space-y-2">
    <h2 id="finish-setup-heading" className="text-xl font-semibold">
      Finish setting up
    </h2>
    <ul className="divide-y rounded-lg border">
      {FINISH_SETUP_ITEMS.map(item => {
        const href = item.href(showId);
        return (
          <li key={item.key}>
            <a
              href={href}
              onClick={event => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
                event.preventDefault();
                onOpen(href);
              }}
              className="flex min-h-12 items-center gap-3 px-4 py-3 text-left hover:bg-muted/50"
            >
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{item.label}</span>
                <span className="block text-sm text-muted-foreground">{item.detail}</span>
              </span>
              <Badge variant={item.blocksOpening ? 'destructive' : 'secondary'}>
                {item.blocksOpening ? 'Needed to open' : 'Optional'}
              </Badge>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            </a>
          </li>
        );
      })}
    </ul>
  </section>
);
