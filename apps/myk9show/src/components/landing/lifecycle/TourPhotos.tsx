import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { steps } from './heartland';

export function TourPhotos({ index }: { index: number }) {
  const selected = useRef<HTMLImageElement>(null);
  const [{ front, back }, setLayers] = useState({ front: 0, back: -1 });

  // Only the current selection may replace the displayed photo. Wait for
  // native lazy loading before decoding, including when a neighbor is cached.
  useLayoutEffect(() => {
    const image = selected.current!;
    let active = true;
    async function reveal() {
      try {
        await image.decode();
      } catch {
        // A failed request keeps the previous photo. A srcset change fires load again.
        return;
      }
      if (active)
        setLayers(layers =>
          layers.front === index ? layers : { front: index, back: layers.front }
        );
    }
    image.addEventListener('load', reveal);
    if (image.complete && image.naturalWidth) void reveal();
    return () => {
      active = false;
      image.removeEventListener('load', reveal);
    };
  }, [index]);

  // Overlapping all seven images would defeat lazy loading.
  return steps.map(
    ({ photo, focus }, i) =>
      (Math.abs(index - i) <= 1 || i === front || i === back) && (
        <img
          key={photo}
          data-photo={photo}
          ref={i === index ? selected : null}
          alt=""
          className={i === front ? 'scene on' : i === back ? 'scene previous' : 'scene'}
          style={{ '--focus': focus } as CSSProperties}
          loading="lazy"
          decoding="async"
          src={'/landing/heartland/' + photo + '.webp'}
          srcSet={
            '/landing/heartland/' +
            photo +
            '-sm.webp 850w, /landing/heartland/' +
            photo +
            '.webp 1672w'
          }
          sizes="100vw"
        />
      )
  );
}
