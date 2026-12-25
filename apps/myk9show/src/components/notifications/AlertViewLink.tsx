import type { MouseEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { isInternalHref } from '@/components/common/recordBackTo';

interface AlertViewLinkProps {
  url: string;
  className: string;
  onClick: (event: MouseEvent<HTMLAnchorElement>) => void;
}

/**
 * The "View" link on an alert. An in-app address changes the page without a
 * reload (MYK9-3530); the real href stays so a modified click opens a new tab.
 */
export function AlertViewLink({ url, className, onClick }: AlertViewLinkProps) {
  const navigate = useNavigate();

  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    onClick(event);
    const isPlainClick =
      event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
    if (isPlainClick && isInternalHref(url)) {
      event.preventDefault();
      navigate(url);
    }
  }

  return (
    <a href={url} onClick={handleClick} className={className}>
      View &rarr;
    </a>
  );
}
