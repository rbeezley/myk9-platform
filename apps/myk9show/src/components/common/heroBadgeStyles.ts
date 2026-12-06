import type { HeroBadge } from './DetailHero';

/** The colours of a hero badge, shared by the detail hero and the show header's entry status. */
export const badgeStyles: Record<HeroBadge['variant'], string> = {
  success: 'bg-success/10 text-success border-success/20',
  warning: 'bg-warning/10 text-warning border-warning/20',
  destructive: 'bg-destructive/10 text-destructive border-destructive/20',
  default: 'bg-muted text-muted-foreground border-border',
};
