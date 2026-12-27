import { Link } from 'react-router-dom';
import { ADD_YOUR_CLUB, FIND_A_SHOW } from './landingCtas';
import { useRef, useEffect, useState } from 'react';
export function LandingHeader({ signedIn = false }: { signedIn?: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const menu = useRef<HTMLButtonElement>(null);
  const header = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!expanded) return;
    header.current?.querySelector<HTMLAnchorElement>('nav a')?.focus();
    function dismiss(event: Event) {
      if (!header.current?.contains(event.target as Node)) setExpanded(false);
    }
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
    };
  }, [expanded]);
  return (
    <>
      <svg style={{ display: 'none' }} aria-hidden="true">
        <defs>
          <symbol id="arrow" viewBox="0 0 24 24">
            <path d="M3 12h17m-7-7 7 7-7 7" />
          </symbol>
          <symbol id="down" viewBox="0 0 24 24">
            <path d="M12 3v17m-7-7 7 7 7-7" />
          </symbol>
          <symbol id="zoom" viewBox="0 0 24 24">
            <circle cx="10" cy="10" r="7" />
            <path d="m15 15 6 6M7 10h6M10 7v6" />
          </symbol>
        </defs>
      </svg>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header
        className="top l-hdr"
        ref={header}
        onKeyDown={event => {
          if (expanded && event.key === 'Escape') {
            setExpanded(false);
            menu.current?.focus();
          }
        }}
        onClick={event => {
          if ((event.target as Element).closest('a')) setExpanded(false);
        }}
      >
        <a className="brand" href="#start">
          <img className="logo" src="/logo.svg" alt="myK9Show" />
        </a>
        <nav className={expanded ? 'open' : undefined} id="nav" aria-label="Main">
          <a href="#how">How it works</a>
          <a href="#pricing">Pricing</a>
          <a href="#faq">FAQ</a>
          <a className="mobile-club" aria-label="Add your club from menu" href={ADD_YOUR_CLUB.href}>
            Add your club
          </a>
          <Link to={FIND_A_SHOW.to}>Find a show</Link>
        </nav>
        {!signedIn && <Link to="/sign-in">Sign in</Link>}
        <a href={ADD_YOUR_CLUB.href} className="btn">
          Add your club
        </a>
        <button
          type="button"
          id="menu"
          aria-label="Menu"
          aria-controls="nav"
          ref={menu}
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          <svg viewBox="0 0 24 24">
            <path d="M2 5h20M2 12h20M2 19h20" />
          </svg>
        </button>
      </header>
    </>
  );
}
