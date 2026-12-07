import './clubOverviewVideo.css';

// The 69 s exhibitor explainer (MYK9-2848), played from our own files: no request to a third party,
// and the preload="none" below means a first-time visitor downloads nothing until they press play.
// INTENT: say "waiting list", never "waitlist", and keep the waiting list and pay-at-the-show claims
// conditional: clubs can turn both off (docs/qa/landing-lifecycle-evidence.md, E1 and E2).
// INTENT: no "paperwork" or "paperless" (owner, 2026-11-27, MYK9-2517): the video says "mailing in a
// stack of forms", which online entry replaces, and promises nothing about the gate's run sheet or
// the judge's scoresheets.
export function ExhibitorExplainerVideo() {
  return (
    <section className="lc-video" id="exhibitor-video" aria-labelledby="exhibitor-video-title">
      <div className="l-container lc-video-inner">
        <div className="lc-video-copy">
          <span className="l-eyebrow">For exhibitors</span>
          <h2 id="exhibitor-video-title" className="l-h2">
            Enter, run and see your results from your phone.
          </h2>
          <p>
            Find a show, enter in minutes, and see your armband, run order and results. Where a club
            offers one, you can join a waiting list when a class is full.
          </p>
        </div>
        <div className="lc-video-frame">
          <video
            controls
            preload="none"
            playsInline
            poster="/landing/exhibitor-explainer-poster.jpg"
            width={960}
            height={540}
            aria-label="myK9Show for exhibitors: a 69 second video"
          >
            <source src="/landing/exhibitor-explainer.mp4" type="video/mp4" />
            <track
              kind="captions"
              src="/landing/exhibitor-explainer.vtt"
              srcLang="en"
              label="English"
              default
            />
          </video>
        </div>
      </div>
    </section>
  );
}
