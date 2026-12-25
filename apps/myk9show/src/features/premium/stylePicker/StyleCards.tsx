import { cn } from '@/lib/utils';
import { PREMIUM_STYLE_LABELS, type PremiumStyle } from '@/types/premium-types';
import { isRecommended, STYLE_PICKER_ORDER, styleCardLine, styleImage } from './catalog';

interface StyleCardsProps {
  selected: PremiumStyle;
  published: PremiumStyle | null;
  scentWork: boolean;
  disabled: boolean;
  onSelect: (style: PremiumStyle) => void;
}

export function StyleCards({
  selected,
  published,
  scentWork,
  disabled,
  onSelect,
}: StyleCardsProps) {
  return (
    <ul className="grid grid-cols-2 gap-2.5" aria-label="Premium styles">
      {STYLE_PICKER_ORDER.map(style => {
        const isSelected = style === selected;
        return (
          <li key={style}>
            <button
              type="button"
              aria-current={isSelected ? 'true' : undefined}
              disabled={disabled}
              onClick={() => onSelect(style)}
              className={cn(
                'flex h-full w-full flex-col rounded-lg border-2 bg-card p-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60',
                isSelected
                  ? 'border-primary bg-primary/10'
                  : 'border-border hover:border-primary/50'
              )}
            >
              <img
                src={styleImage(style, 'thumb')}
                alt=""
                loading="lazy"
                className="aspect-[2/1] w-full rounded object-cover object-top"
              />
              <span className="flex flex-wrap items-center justify-between gap-x-2 px-1 pt-1 text-base font-semibold text-foreground">
                {PREMIUM_STYLE_LABELS[style]}
                {style === published ? (
                  <span className="rounded-full border border-success px-2 text-sm text-foreground">
                    Published
                  </span>
                ) : isSelected ? (
                  <span className="rounded-full bg-primary px-2 text-sm text-primary-foreground">
                    Selected
                  </span>
                ) : null}
              </span>
              <span
                className={cn(
                  'px-1 pb-0.5 text-sm leading-snug text-foreground',
                  isRecommended(style, scentWork) && 'font-bold'
                )}
              >
                {styleCardLine(style, scentWork)}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
