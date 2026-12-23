import { HeritageOrnamentRule } from './HeritageOrnamentRule';

/** The centered heading over an ornament rule that opens every Heritage section (MYK9-3401). */
export function HeritageSectionHead({ title }: { title: string }) {
  return (
    <header className="hl-sec-head">
      <h2>{title}</h2>
      <HeritageOrnamentRule variant="gold" className="hl-sec-head__rule" />
    </header>
  );
}
