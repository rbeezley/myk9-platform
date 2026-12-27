import { Link } from 'react-router-dom';
import { ADD_YOUR_CLUB, CREATE_ACCOUNT, FIND_A_SHOW } from './landingCtas';
import { HERO_PHOTO_SIZES } from './heroPhoto';
export function TrialActions() {
  return (
    <div className="actions">
      <a className="btn" href={ADD_YOUR_CLUB.href}>
        Add your club{' '}
        <svg aria-hidden="true">
          <use href="#arrow" />
        </svg>
      </a>
      <Link className="btn secondary" to={FIND_A_SHOW.to}>
        Find a show
      </Link>
    </div>
  );
}
export function LandingHero({ signedIn }: { signedIn: boolean }) {
  return (
    <>
      <section id="top" className="hero" aria-labelledby="hero-title">
        <figure>
          <img
            fetchPriority="high"
            src="/landing/heartland/pair.webp"
            srcSet="/landing/heartland/pair-sm.webp 850w, /landing/heartland/pair.webp 1672w"
            sizes={HERO_PHOTO_SIZES}
            alt="Ziva and Tera sitting together in tall grass on an autumn day"
          />
          <figcaption>Ziva &amp; Tera</figcaption>
        </figure>
        <div>
          <div className="eyebrow">Scent work trial management</div>
          <h1 id="hero-title">
            From premium list
            <br />
            to <em>placements.</em>
          </h1>
          <p className="intro">
            Clubs publish trials and score offline. Exhibitors enter, check in and see results on
            their phones.
          </p>
          <TrialActions />
          {!signedIn && (
            <p className="exhibitor-signup">
              Entering a show? <Link to={CREATE_ACCOUNT.to}>{CREATE_ACCOUNT.label}</Link>
            </p>
          )}
          <p className="fee">
            <strong>Free for clubs.</strong> A small service fee applies to each online entry.
          </p>
          <a className="link" href="#how">
            <svg aria-hidden="true">
              <use href="#down" />
            </svg>
            Follow a trial from start to finish
          </a>
        </div>
      </section>
      <div className="facts" id="facts">
        <p className="fact">
          <b>Since 2013</b> RyKris has built software for scent sports.
        </p>
        <p className="fact">
          <b>More than 200 clubs</b> run trials with our earlier programs, mySWT and myNWT.
        </p>
        <p className="fact">
          <b>Three registries</b> AKC Scent Work, UKC Nosework and ASCA Scent Detection.
        </p>
        <p className="fact">
          <b>Offline scoring</b> Scores stay on the device until it reconnects.
        </p>
      </div>
      <div id="how" className="lead">
        <div>
          <div className="eyebrow">The show day tour</div>
          <h2>
            Two dogs.
            <br />
            <em>One show day.</em>
          </h2>
        </div>
        <p>
          <b>Heartland Scent Work Classic</b> Meet Ziva, a Belgian Tervuren, and Tera, a Dutch
          Shepherd. Follow our founder’s dogs through a fictional AKC trial in Lawrence, Kansas.
          Choose a chapter, then select a screenshot to step through the app screens.
        </p>
      </div>
    </>
  );
}
