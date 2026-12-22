export interface SectionLink {
  id: string;
  label: string;
}

/** The page's sections by name. Sticks under the app header once scrolled to; wraps on a phone. */
export function SectionNav({ links }: { links: SectionLink[] }) {
  return (
    <nav aria-label="Show sections" className="fgl-nav">
      {links.map(link => (
        <a key={link.id} href={`#${link.id}`}>
          {link.label}
        </a>
      ))}
    </nav>
  );
}
