import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { TourPhotos } from './TourPhotos';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { steps, labels, type OpenGallery } from './heartland';

const last = steps.length - 1;
const number = (i: number) => String(i + 1).padStart(2, '0');

export function HeartlandTour({ open }: { open: OpenGallery }) {
  const tour = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  // Announce explicit chapter choices only. Passing the tour on the way to
  // Pricing should not read out seven headings.
  const [announced, setAnnounced] = useState<number | null>(null);
  // Choose once for this tour. Rotation must not change the source of chapter
  // selection. A tablet can also have a mouse or trackpad attached.
  const [buttons] = useState(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia?.('(any-pointer: coarse), (max-width: 1024px)').matches
  );
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)');
  const manual = buttons || reduced;
  const step = steps[index];

  function geometry() {
    const section = tour.current!;
    const panel = stage.current!;
    const top = parseFloat(getComputedStyle(panel).top) || 0;
    return {
      start: window.scrollY + section.getBoundingClientRect().top - top,
      distance: Math.max(1, section.offsetHeight - panel.offsetHeight),
    };
  }
  function jump(i: number) {
    if (i > last) {
      const roles = document.getElementById('roles');
      roles?.focus({ preventScroll: true });
      roles?.scrollIntoView();
      return;
    }
    if (i < 0) return;
    setIndex(i);
    setAnnounced(i);
    if (!manual) {
      const { start, distance } = geometry();
      window.scrollTo({ top: start + (distance * i) / last, behavior: 'instant' });
    }
  }
  useEffect(() => {
    // With buttons, only jump() can change the selected chapter.
    if (manual) return;
    let frame = 0;
    function sync() {
      frame = 0;
      const { start, distance } = geometry();
      const progress = Math.max(0, Math.min(1, (window.scrollY - start) / distance)) * last;
      const active = Math.round(progress);
      setIndex(active);
      setAnnounced(previous => (previous === active ? previous : null));
      stage.current?.style.setProperty('--scale', String(1.032 + 0.048 * (progress - active)));
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(sync);
    }
    sync();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [manual]);
  function openPreview() {
    open(step.slides, step.slides.indexOf(step.preview));
  }
  const count = number(index) + ' / ' + number(last);
  return (
    <section
      ref={tour}
      id="tour"
      className={manual ? 'manual' : undefined}
      aria-label="A trial with Ziva and Tera"
    >
      <div ref={stage} className="stage" data-scene={step.preview}>
        <TourPhotos index={index} />
        <div className="shade" />
        <div className="bar">
          <strong>Heartland &nbsp; / &nbsp; October 16, 2027</strong>
          <div className="controls">
            <a href="#roles">
              Skip tour{' '}
              <svg aria-hidden="true">
                <use href="#down" />
              </svg>
            </a>
          </div>
        </div>
        <div className="chapter">
          <div className="eyebrow">
            {count} &nbsp; {step.time}
          </div>
          <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
            {announced === index ? step.title + ' ' + step.accent : ''}
          </span>
          <h2>
            {step.title} <em>{step.accent}</em>
          </h2>
          <p>{step.description}</p>
          <div className="screen">
            <button type="button" className="window" aria-haspopup="dialog" onClick={openPreview}>
              <img
                key={step.preview}
                loading="lazy"
                src={'/landing/heartland/views/' + step.preview + '.webp'}
                alt={labels[step.preview]}
                style={{ '--pos': '50% ' + step.crop } as CSSProperties}
              />
            </button>
            <button
              type="button"
              className="inspect"
              id="openScreen"
              aria-haspopup="dialog"
              onClick={openPreview}
            >
              <svg aria-hidden="true">
                <use href="#zoom" />
              </svg>
              View full screen
            </button>
          </div>
        </div>
        <div className="rail">
          <span id="count">{count}</span>
          <div id="chapters" role="group" aria-label="Jump to a chapter">
            {steps.map(({ name }, i) => (
              <button
                key={name}
                type="button"
                aria-label={'Chapter ' + (i + 1) + ' ' + name}
                aria-current={i === index ? 'step' : undefined}
                onClick={() => jump(i)}
              >
                <span>{number(i)}</span>
                {name}
              </button>
            ))}
          </div>
          <div className="nexts">
            <button
              type="button"
              className="round"
              aria-disabled={!index}
              onClick={() => jump(index - 1)}
              aria-label="Previous chapter"
            >
              <svg style={{ transform: 'rotate(180deg)' }}>
                <use href="#arrow" />
              </svg>
            </button>
            <button
              type="button"
              className="round"
              onClick={() => jump(index + 1)}
              aria-label={index === last ? 'Finish tour' : 'Next chapter'}
            >
              <svg>
                <use href="#arrow" />
              </svg>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
