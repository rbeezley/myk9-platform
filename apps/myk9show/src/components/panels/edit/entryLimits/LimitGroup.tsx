import type { ReactNode, Ref } from 'react';

/** A headed group inside the Entry limits card. */
export function LimitGroup({
  title,
  id,
  cardRef,
  children,
}: {
  title: string;
  id?: string | undefined;
  cardRef?: Ref<HTMLDivElement> | undefined;
  children: ReactNode;
}) {
  return (
    <div ref={cardRef} className="border-t pt-4">
      <h4
        id={id}
        tabIndex={id ? -1 : undefined}
        className="scroll-mt-20 text-sm font-medium uppercase tracking-wide text-muted-foreground"
      >
        {title}
      </h4>
      {children}
    </div>
  );
}
