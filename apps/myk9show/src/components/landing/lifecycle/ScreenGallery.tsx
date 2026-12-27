import { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { labels, notes, type Slide } from './heartland';

export function ScreenGallery({
  slides,
  start,
  dismiss,
}: {
  slides: readonly Slide[];
  start: number;
  dismiss: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(start);
  const [zoom, setZoom] = useState(false);
  const slide = slides[index];
  const advance =
    index === slides.length - 1
      ? 'Done'
      : slide === 'schedule' && slides[0] === 'schedule'
        ? 'Container order'
        : slide === 'order' && slides[0] === 'schedule'
          ? 'Exterior order'
          : slide === 'call'
            ? 'See Ring 1'
            : 'Next';
  useLayoutEffect(() => {
    const current = dialog.current!;
    const opener = document.activeElement;
    current.showModal();
    return () => {
      current.close();
      if (opener instanceof HTMLElement) opener.focus({ preventScroll: true });
    };
  }, []);
  function show(next: number) {
    if (next >= slides.length) {
      dismiss();
      return;
    }
    if (next < 0) return;
    setZoom(false);
    setIndex(next);
  }
  return (
    <dialog
      id="viewer"
      ref={dialog}
      aria-labelledby="caption"
      onCancel={dismiss}
      onClose={event => {
        // Ignore a queued close from an earlier layout-effect cleanup.
        if (dialog.current === event.currentTarget && !event.currentTarget.open) dismiss();
      }}
      onClick={event => {
        if (event.target === event.currentTarget) dismiss();
      }}
      onKeyDown={event => {
        if (!zoom && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
          event.preventDefault();
          show(index + (event.key === 'ArrowRight' ? 1 : -1));
        }
      }}
    >
      <div className="dialogbar">
        <strong id="caption" aria-live="polite">
          {index + 1} / {slides.length} &nbsp; {labels[slide]}
        </strong>
        <button type="button" id="zoomBtn" className="link" onClick={() => setZoom(!zoom)}>
          {zoom ? 'Fit screen' : 'Zoom in'}
        </button>
        <button type="button" className="close" aria-label="Close" onClick={dismiss}>
          &times;
        </button>
      </div>
      <div className={zoom ? 'big zoom' : 'big'} tabIndex={0}>
        <img
          key={slide}
          src={'/landing/heartland/views/' + slide + '.webp'}
          alt={labels[slide] + '. ' + notes[slide]}
          onClick={() => setZoom(!zoom)}
        />
      </div>
      <div className="dialogbar">
        <span id="note">
          {notes[slide]}
          {slide === 'checkout' && (
            <>
              {' '}
              <Link className="underline" to="/fees">
                See current fees
              </Link>
            </>
          )}
        </span>
        <button type="button" id="back" aria-disabled={!index} onClick={() => show(index - 1)}>
          Back
        </button>
        <button type="button" id="advance" onClick={() => show(index + 1)}>
          {advance}
        </button>
      </div>
    </dialog>
  );
}
