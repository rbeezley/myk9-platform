import { Link } from 'react-router-dom';
import { FIND_A_SHOW } from './landingCtas';
import { stories, type OpenGallery } from './heartland';
export function LandingFooter({ open }: { open: OpenGallery }) {
  return (
    <footer>
      <div className="foot">
        <div>
          <a href="#start">
            <img className="logo" id="footmark" src="/logo.svg" alt="myK9Show" />
          </a>
          <p>Software for the scent sport community, built by RyKris since 2013.</p>
        </div>
        <div>
          <b>Explore</b>
          <a href="#how">Trial tour</a>
          <button type="button" onClick={() => open(stories[2])} className="demo">
            Offline scoring
          </button>
          <a href="#pricing">Pricing</a>
          <Link to={FIND_A_SHOW.to}>Find a show</Link>
        </div>
        <div>
          <b>Get help</b>
          <a href="#faq">FAQ</a>
          <Link to="/fees">Fee details</Link>
          <a href="mailto:richard@myk9t.com">Contact us</a>
          <Link to="/about">About RyKris</Link>
        </div>
        <div>
          <b>Company</b>
          <Link to="/terms">Terms</Link>
          <Link to="/privacy">Privacy</Link>
          <Link to="/sms">SMS alerts</Link>
        </div>
      </div>
      <div className="copy">
        <span>&copy; {new Date().getFullYear()} RyKris LLC</span>
        <a href="#start">Back to top &uarr;</a>
      </div>
    </footer>
  );
}
