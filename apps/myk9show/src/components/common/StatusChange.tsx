import { useLayoutEffect, useRef, type ReactNode } from 'react';

/** Replace only the content, never the focused control. A first paint is not a change. */
export function StatusChange({
  value,
  children,
  animated = true,
}: {
  value: string;
  children: ReactNode;
  animated?: boolean;
}) {
  const previous = useRef(value);
  const content = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (animated && previous.current !== value) {
      content.current?.classList.add(
        'motion-safe:animate-in',
        'motion-safe:fade-in-50',
        'motion-safe:duration-state'
      );
    }
    previous.current = value;
  }, [value, animated]);

  return (
    <span key={value} ref={content} className="inline-flex items-center gap-1.5">
      {children}
    </span>
  );
}
