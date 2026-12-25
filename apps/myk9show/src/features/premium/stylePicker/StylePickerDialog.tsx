import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { cn } from '@/lib/utils';
import { PREMIUM_STYLE_LABELS, type PremiumStyle } from '@/types/premium-types';
import { ShowStyleSaveError } from '@/features/premium/showStylePersistence';
import { STYLE_PICKER_ORDER } from './catalog';
import { PublishSavedStyle } from './PublishSavedStyle';
import { StyleCards } from './StyleCards';
import { StylePreview, type PreviewTab } from './StylePreview';

export interface StylePickerDialogProps {
  onClose: () => void;
  showName: string;
  /** A saved show previews with its own details; without one, sample pictures. */
  showId?: string | undefined;
  value: PremiumStyle;
  published: PremiumStyle | null;
  scentWork: boolean;
  ownPremium?: boolean;
  /**
   * `save` writes the style at once; `form` hands it to a form the secretary still has to save.
   */
  mode: 'save' | 'form';
  onChoose: (style: PremiumStyle) => void | Promise<void>;
}

const ALSO_CHANGES =
  'The style also changes your entry blank, entry confirmation screen and confirmation emails.';

/** The one place a premium style is chosen (MYK9-3405). Mounted only while open. */
export default function StylePickerDialog({
  onClose,
  showName,
  showId,
  value,
  published,
  scentWork,
  ownPremium = false,
  mode,
  onChoose,
}: StylePickerDialogProps) {
  // Below this the list and a readable preview cannot sit side by side.
  const isPhone = useMediaQuery('(max-width: 1023px)');
  const [selected, setSelected] = useState<PremiumStyle>(value);
  const [tab, setTab] = useState<PreviewTab>('page');
  const [phoneView, setPhoneView] = useState<'list' | 'preview'>('list');
  const [fullScreen, setFullScreen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedStyle, setSavedStyle] = useState<PremiumStyle | null>(null);

  const online = useIsOnline();
  const cannotSave = mode === 'save' && !online;
  const name = PREMIUM_STYLE_LABELS[selected];
  const position = STYLE_PICKER_ORDER.indexOf(selected);
  const showList = !fullScreen && (!isPhone || phoneView === 'list');
  const showPreview = !isPhone || phoneView === 'preview' || fullScreen;
  const showFooter = !fullScreen && showPreview;

  const select = (style: PremiumStyle) => {
    setSelected(style);
    setError(null);
    setPhoneView('preview');
  };
  const step = (by: number) => {
    const next =
      STYLE_PICKER_ORDER[(position + by + STYLE_PICKER_ORDER.length) % STYLE_PICKER_ORDER.length];
    if (next) select(next);
  };

  const choose = async () => {
    setSaving(true);
    setError(null);
    try {
      await onChoose(selected);
      if (mode === 'save' && published && published !== selected) setSavedStyle(selected);
      else onClose();
    } catch (failure) {
      setError(
        failure instanceof ShowStyleSaveError
          ? failure.message
          : 'We could not confirm whether the style was saved. Restart the app before trying again.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={open => !open && !saving && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="flex h-[100dvh] max-h-[100dvh] w-screen max-w-none flex-col gap-0 p-0 sm:rounded-none"
      >
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2 sm:px-6">
          {isPhone && phoneView === 'preview' && !savedStyle ? (
            <>
              <Button
                type="button"
                variant="outline"
                size="touch"
                disabled={saving}
                onClick={() => {
                  setPhoneView('list');
                  setFullScreen(false);
                }}
              >
                All styles
              </Button>
              <div className="text-center">
                <DialogTitle className="text-lg">{name}</DialogTitle>
                <DialogDescription className="text-sm text-foreground">
                  {position + 1} of {STYLE_PICKER_ORDER.length}
                </DialogDescription>
              </div>
              <div className="flex gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="touch"
                  disabled={saving}
                  aria-label="Previous style"
                  onClick={() => step(-1)}
                >
                  <ChevronLeft className="h-6 w-6" aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="touch"
                  disabled={saving}
                  aria-label="Next style"
                  onClick={() => step(1)}
                >
                  <ChevronRight className="h-6 w-6" aria-hidden="true" />
                </Button>
              </div>
            </>
          ) : (
            <>
              <div className="min-w-0">
                <DialogTitle className="text-xl">Premium style</DialogTitle>
                <DialogDescription className="text-sm text-foreground">
                  {showName || 'Your new show'}
                </DialogDescription>
              </div>
              <Button
                type="button"
                variant="outline"
                size="touch"
                disabled={saving}
                onClick={onClose}
              >
                Close
              </Button>
            </>
          )}
        </header>

        {savedStyle && showId && published ? (
          <PublishSavedStyle
            showId={showId}
            style={savedStyle}
            published={published}
            ownPremium={ownPremium}
            onDone={onClose}
          />
        ) : (
          <>
            <div className="flex min-h-0 flex-1 gap-4 p-3 sm:p-5">
              {showList && (
                <div
                  className={cn(
                    'min-h-0 overflow-y-auto',
                    isPhone ? 'w-full' : 'w-[30rem] shrink-0'
                  )}
                >
                  {isPhone && (
                    <p className="mb-2 text-base text-foreground">Tap a style to see it.</p>
                  )}
                  <StyleCards
                    selected={selected}
                    published={published}
                    scentWork={scentWork}
                    disabled={saving}
                    onSelect={select}
                  />
                </div>
              )}
              {showPreview && (
                <div className="min-h-0 min-w-0 flex-1">
                  <StylePreview
                    showId={showId}
                    style={selected}
                    tab={tab}
                    onTabChange={setTab}
                    fullScreen={fullScreen}
                    onFullScreenChange={setFullScreen}
                    ownPremium={ownPremium}
                  />
                </div>
              )}
            </div>
            {showFooter && (
              <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 sm:px-6">
                <div className="min-w-0 flex-1 basis-64 text-base text-foreground">
                  {published && published !== selected && (
                    <p>
                      <strong>Exhibitors currently see {PREMIUM_STYLE_LABELS[published]}.</strong>{' '}
                      They will not see {name} until you publish.
                    </p>
                  )}
                  <p className="text-sm sm:text-base">{ALSO_CHANGES}</p>
                  {cannotSave && <p>Reconnect to save a style.</p>}
                  {error && (
                    <p role="alert" className="text-destructive">
                      {error}
                    </p>
                  )}
                </div>
                <div className="flex w-full gap-3 sm:w-auto">
                  {!isPhone && (
                    <Button
                      type="button"
                      variant="outline"
                      size="touch"
                      disabled={saving}
                      onClick={onClose}
                    >
                      Cancel
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="touch"
                    className="flex-1"
                    disabled={saving || cannotSave || selected === value}
                    onClick={() => void choose()}
                  >
                    {saving
                      ? 'Saving…'
                      : selected === value
                        ? `${name} is your style`
                        : `${mode === 'save' ? 'Save' : 'Use'} ${name}`}
                  </Button>
                </div>
              </footer>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
