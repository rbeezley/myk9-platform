import React, { useEffect, useRef } from 'react';
import { useParams } from 'react-router-dom';
import { List, PanelLeftClose } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { MasterDetailLayout, MASTER_DETAIL_QUERY } from '@/components/layout/MasterDetailLayout';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useViewPreference } from '@/hooks/useViewPreference';

const PANE_MODES = ['open', 'folded'] as const;
type PaneMode = (typeof PANE_MODES)[number];

type DogsSplitLayoutProps = Omit<
  React.ComponentProps<typeof MasterDetailLayout>,
  'listHeader' | 'listHidden'
> & {
  /** The list's header; `hideButton` goes in it, to fold the list away beside an open dog. */
  listHeader: (hideButton: React.ReactNode) => React.ReactNode;
};

/**
 * The Dogs list beside the open dog, with a remembered choice to hide the list so the dog page
 * gets the full width. Only the split offers it: a phone and select mode have no list to hide.
 */
export function DogsSplitLayout({ listHeader, ...layout }: DogsSplitLayoutProps) {
  const isWide = useMediaQuery(MASTER_DETAIL_QUERY);
  // With no dog in the URL the detail is only the "Select a dog" prompt, so the list stays.
  const { id: openDogId } = useParams<{ id: string }>();
  const split = Boolean(openDogId) && Boolean(layout.detail) && isWide;
  const [mode, setMode] = useViewPreference<PaneMode>('dogs-pane', 'open', PANE_MODES);
  const folded = split && mode === 'folded';
  const rootRef = useRef<HTMLDivElement>(null);
  const focusAfterToggle = useRef<PaneMode | null>(null);

  // The control that was clicked unmounts on toggle; put focus where the reader now is.
  useEffect(() => {
    const target = focusAfterToggle.current;
    focusAfterToggle.current = null;
    if (!target) return;
    const selector = target === 'folded' ? '[data-dogs-list-show]' : '[data-dogs-list-hide]';
    rootRef.current?.querySelector<HTMLElement>(selector)?.focus();
  }, [mode]);

  const toggle = (next: PaneMode) => {
    focusAfterToggle.current = next;
    setMode(next);
  };

  const hideButton = split ? (
    <Button
      variant="ghost"
      className="h-11 gap-1.5 px-3"
      data-dogs-list-hide
      onClick={() => toggle('folded')}
    >
      <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
      Hide list
    </Button>
  ) : null;

  return (
    <div ref={rootRef}>
      {/* A fixed slot ahead of the split, so showing the button never remounts the dog. */}
      <div className={folded ? 'pb-3' : 'hidden'}>
        {folded && (
          <Button
            variant="outline"
            className="h-11"
            data-dogs-list-show
            onClick={() => toggle('open')}
          >
            <List className="mr-2 h-4 w-4" aria-hidden="true" />
            Show list
          </Button>
        )}
      </div>
      <MasterDetailLayout {...layout} listHeader={listHeader(hideButton)} listHidden={folded} />
    </div>
  );
}
