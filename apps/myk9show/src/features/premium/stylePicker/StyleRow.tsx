import { lazy, Suspense, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { PREMIUM_STYLE_LABELS, type PremiumStyle } from '@/types/premium-types';
import { styleImage } from './catalog';
import type { StylePickerDialogProps } from './StylePickerDialog';

const StylePickerDialog = lazy(() => import('./StylePickerDialog'));

interface StyleRowProps {
  picker: Omit<StylePickerDialogProps, 'onClose'>;
  /** What the style name is introduced as. */
  title?: string;
  /** Lines under the style name. */
  children?: ReactNode;
}

/** A style's picture, its name and the one "Change style" button, wherever a show shows it. */
export function StyleRow({ picker, title = 'Style', children }: StyleRowProps) {
  const [open, setOpen] = useState(false);
  const { value, published } = picker;
  const exhibitorsSee = published !== value ? published : null;
  const name = (style: PremiumStyle) => PREMIUM_STYLE_LABELS[style];

  return (
    <div className="flex w-full flex-wrap items-center gap-3">
      <div className="relative w-28 shrink-0">
        <img
          src={styleImage(value, 'thumb')}
          alt=""
          className="aspect-[2/1] w-full rounded border border-border object-cover object-top"
        />
        {exhibitorsSee && (
          <span className="absolute left-1 top-1 rounded bg-warning px-1.5 text-sm font-semibold text-warning-foreground">
            Draft
          </span>
        )}
      </div>
      <div className="min-w-0 flex-1 basis-40">
        <p className="text-base font-semibold text-foreground">
          {title}: {name(value)}
        </p>
        {exhibitorsSee && (
          <p className="text-sm text-foreground">
            <strong>Exhibitors see {name(exhibitorsSee)}.</strong> {name(value)} is saved but not
            published.
          </p>
        )}
        {children}
      </div>
      <Button type="button" variant="outline" size="touch" onClick={() => setOpen(true)}>
        Change style
      </Button>
      {open && (
        <Suspense fallback={null}>
          <StylePickerDialog {...picker} onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </div>
  );
}
