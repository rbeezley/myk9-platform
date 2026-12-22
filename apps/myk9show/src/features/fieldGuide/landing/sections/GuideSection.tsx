import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

/** One headed section of the guide, ruled off from the one above it. */
export function GuideSection({
  id,
  title,
  icon: Icon,
  children,
}: {
  id: string;
  title: string;
  icon?: LucideIcon;
  children: ReactNode;
}) {
  return (
    <section id={id} className="fgl-section fgl-column" aria-labelledby={`${id}-heading`}>
      <h2 id={`${id}-heading`}>
        {Icon && <Icon aria-hidden="true" className="fgl-icon" />}
        {title}
      </h2>
      {children}
    </section>
  );
}
