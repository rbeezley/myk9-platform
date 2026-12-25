import { lazy, Suspense } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PREMIUM_STYLE_LABELS, type PremiumStyle } from '@/types/premium-types';
import { styleBestFor, styleImage } from './catalog';

// Both previews pull in large code (the eight landing pages, the PDF renderer).
const ShowPagePreview = lazy(() => import('./ShowPagePreview'));
const PremiumListPreview = lazy(() => import('./PremiumListPreview'));

export type PreviewTab = 'page' | 'premium';

interface StylePreviewProps {
  showId: string | undefined;
  style: PremiumStyle;
  tab: PreviewTab;
  onTabChange: (tab: PreviewTab) => void;
  fullScreen: boolean;
  onFullScreenChange: (fullScreen: boolean) => void;
  ownPremium?: boolean | undefined;
}

export function StylePreview({
  showId,
  style,
  tab,
  onTabChange,
  fullScreen,
  onFullScreenChange,
  ownPremium,
}: StylePreviewProps) {
  const name = PREMIUM_STYLE_LABELS[style];
  return (
    <section aria-label={`Preview of ${name}`} className="flex h-full min-h-0 flex-col gap-2">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="hidden text-lg font-semibold text-foreground md:block">
            Previewing {name}
          </h3>
          <p className="text-base text-foreground">Best for: {styleBestFor(style)}</p>
        </div>
        <div className="flex w-full items-center gap-2 md:w-auto">
          <Tabs
            className="min-w-0 flex-1"
            value={tab}
            onValueChange={value => onTabChange(value as PreviewTab)}
          >
            <TabsList className="h-auto w-full">
              <TabsTrigger value="page" className="min-h-11 flex-1 px-2 text-sm md:text-base">
                Show page
              </TabsTrigger>
              <TabsTrigger value="premium" className="min-h-11 flex-1 px-2 text-sm md:text-base">
                Premium PDF
              </TabsTrigger>
            </TabsList>
          </Tabs>
          <Button
            type="button"
            variant="outline"
            size="touch"
            aria-label={fullScreen ? 'Exit full screen' : 'Full screen'}
            onClick={() => onFullScreenChange(!fullScreen)}
          >
            {fullScreen ? (
              <Minimize2 className="h-5 w-5 md:mr-2" aria-hidden="true" />
            ) : (
              <Maximize2 className="h-5 w-5 md:mr-2" aria-hidden="true" />
            )}
            <span className="hidden md:inline">
              {fullScreen ? 'Exit full screen' : 'Full screen'}
            </span>
          </Button>
        </div>
      </div>
      <div className="min-h-0 flex-1">
        <Suspense fallback={<p className="text-base text-foreground">Loading preview…</p>}>
          {tab === 'premium' ? (
            <PremiumListPreview ownPremium={ownPremium} showId={showId} style={style} />
          ) : showId ? (
            <ShowPagePreview showId={showId} style={style} />
          ) : (
            <div className="h-full overflow-y-auto">
              <p className="mb-2 text-sm text-foreground">
                Sample show. Your own details appear here after you save the show.
              </p>
              <img
                src={styleImage(style, 'page')}
                alt={`Sample show page in ${name}`}
                className="w-full rounded-md border border-border"
              />
            </div>
          )}
        </Suspense>
      </div>
    </section>
  );
}
