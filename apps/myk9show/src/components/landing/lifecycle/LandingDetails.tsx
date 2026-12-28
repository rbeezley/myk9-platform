import { Link } from 'react-router-dom';
import { TrialActions } from './LandingHero';
import { stories, type OpenGallery } from './heartland';
export function LandingDetails({ open }: { open: OpenGallery }) {
  return (
    <>
      <section className="section" id="roles" tabIndex={-1}>
        <div className="eyebrow">Find your role</div>
        <h2>
          Where will <em>you</em> be?
        </h2>
        <div className="roles">
          <article>
            <svg viewBox="0 0 24 24">
              <rect x="3" y="5" width="18" height="16" rx="2" />
              <path d="M7 3v4M17 3v4M3 10h18M7 15l3 3 6-5" />
            </svg>
            <h3>At the show desk</h3>
            <p>
              Clubs and secretaries can review entries, check payments, manage the waiting list and
              prepare registry reports.
            </p>
            <button type="button" className="link" onClick={() => open(stories[0])}>
              Explore Show Desk{' '}
              <svg aria-hidden="true">
                <use href="#arrow" />
              </svg>
            </button>
          </article>
          <article>
            <svg viewBox="0 0 24 24">
              <ellipse cx="4" cy="10" rx="2" ry="2.6" />
              <ellipse cx="9" cy="5" rx="2" ry="2.6" />
              <ellipse cx="15" cy="5" rx="2" ry="2.6" />
              <ellipse cx="20" cy="10" rx="2" ry="2.6" />
              <path d="M12 11c-3 0-7 5-7 8s5 1 7 1 7 2 7-1-4-8-7-8Z" />
            </svg>
            <h3>On the leash</h3>
            <p>
              Exhibitors can enter multiple dogs, see which class is next and check results between
              searches.
            </p>
            <button type="button" className="link" onClick={() => open(stories[1])}>
              Follow an entry{' '}
              <svg aria-hidden="true">
                <use href="#arrow" />
              </svg>
            </button>
          </article>
          <article>
            <svg viewBox="0 0 24 24">
              <circle cx="12" cy="14" r="8" />
              <path d="M10 2h4M12 2v4m6 2 2-2M12 14l3-3" />
            </svg>
            <h3>At the ring</h3>
            <p>
              Judges and ringside volunteers can see who&rsquo;s up next, time the search and save a
              score offline. Step through a simulated outage with Tera.
            </p>
            <button type="button" onClick={() => open(stories[2])} className="link demo">
              Walk through scoring{' '}
              <svg aria-hidden="true">
                <use href="#arrow" />
              </svg>
            </button>
          </article>
        </div>
      </section>
      <section id="pricing" aria-label="Pricing" className="section split">
        <div>
          <div className="eyebrow">Pricing</div>
          <h2>
            Who pays <em>what?</em>
          </h2>
          <Link to="/fees" className="link">
            See current fees{' '}
            <svg aria-hidden="true">
              <use href="#arrow" />
            </svg>
          </Link>
        </div>
        <div className="prices">
          <div>
            <h3>Free for clubs</h3>
            <p>Your club keeps the full entry fee. There&rsquo;s no subscription to budget for.</p>
          </div>
          <div>
            <h3>A small service fee for online entries</h3>
            <p>
              Exhibitor accounts are free. The service fee covers card processing and helps keep
              myK9Show running. You’ll see it alongside the club’s entry fee before you pay.
            </p>
          </div>
        </div>
      </section>
      <section className="section split story" id="about">
        <figure>
          <img
            loading="lazy"
            decoding="async"
            src="/landing/heartland/portrait.webp"
            srcSet="/landing/heartland/portrait-sm.webp 850w, /landing/heartland/portrait.webp 1672w"
            sizes="(max-width: 850px) 100vw, 50vw"
            alt="Ziva, a Belgian Tervuren in the morning light"
          />
          <figcaption>Ziva, our founder’s Belgian Tervuren.</figcaption>
        </figure>
        <div>
          <div className="eyebrow">Our story</div>
          <h2>
            Built by people who <em>run dogs.</em>
          </h2>
          <p>
            We&rsquo;ve stood at the start line, judged searches and worked the secretary&rsquo;s
            desk. We know how much goes into those few minutes with your dog.
          </p>
          <p>
            We named RyKris after our founder’s kids, Ryan and Kristin. We’ve built scent sport
            software since 2013. We made myK9Show so you can spend less time retyping entries and
            more time with your dog.
          </p>
          <p>It&apos;s the ringside experience you may know as myK9Q, now built right in.</p>
          <Link className="link" to="/about">
            Meet RyKris{' '}
            <svg aria-hidden="true">
              <use href="#arrow" />
            </svg>
          </Link>
        </div>
      </section>
      <section className="section split" id="faq" aria-label="FAQ">
        <div>
          <div className="eyebrow">Common questions</div>
          <h2>
            Before your
            <br />
            <em>first show.</em>
          </h2>
          <a className="link" href="mailto:richard@myk9t.com">
            Ask us a question{' '}
            <svg aria-hidden="true">
              <use href="#arrow" />
            </svg>
          </a>
        </div>
        <div>
          <details>
            <summary>Can we try it before we publish?</summary>
            <p>
              Yes. Create a free account, add your club and build a private draft. You can start
              while your club is under review. Approval usually takes about a day.
            </p>
          </details>
          <details>
            <summary>What if there&rsquo;s no internet at the ring?</summary>
            <p>
              Sign in and save the show on the judge&rsquo;s device while connected. Scores stay on
              that device and send automatically when it reconnects. Signing in, entering a trial
              and paying by card need a connection.
            </p>
          </details>
          <details>
            <summary>Which registries do you support?</summary>
            <p>AKC Scent Work, UKC Nosework and ASCA Scent Detection.</p>
          </details>
          <details>
            <summary>What does an exhibitor pay?</summary>
            <p>
              Your account is free. For each online entry, you pay the club’s entry fee plus a small
              service fee. That fee includes card processing. You’ll see the breakdown before you
              pay.
            </p>
          </details>
          <details>
            <summary>How does our club get paid?</summary>
            <p>
              Connect your club&rsquo;s bank account through Stripe before accepting card payments.
              Stripe pays out to that account. Your club keeps the full entry fee.
            </p>
          </details>
          <details>
            <summary>How do we switch from another program?</summary>
            <p>
              Set up your first show by hand and key in any mail-in entries. There&rsquo;s no import
              from other programs. Once you have a show in myK9Show, you can copy it to start the
              next one.
            </p>
          </details>
          <details>
            <summary>How do results get to the registry?</summary>
            <p>
              For AKC, myK9Show builds the results file in AKC&rsquo;s format and emails it to AKC,
              with a copy to the show secretary. You can also download it and submit it yourself.
              For UKC and ASCA, it prepares reports for your club to submit as each registry
              requires.
            </p>
          </details>
        </div>
      </section>
      <section className="outro" id="close">
        <img
          id="lastPhoto"
          loading="lazy"
          decoding="async"
          src="/landing/heartland/awards.webp"
          srcSet="/landing/heartland/awards-sm.webp 850w, /landing/heartland/awards.webp 1672w"
          sizes="100vw"
          alt="Ziva and Tera wearing ribbons at sunset"
        />
        <div className="eyebrow">Your next trial</div>
        <h2>
          More time
          <br />
          <em>for the dogs.</em>
        </h2>
        <TrialActions />
      </section>
    </>
  );
}
