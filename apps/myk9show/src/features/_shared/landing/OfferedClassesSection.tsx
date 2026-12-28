import { Fragment, useEffect, useRef, type CSSProperties } from 'react';
import type { Show } from '@/types/show-types';
import {
  buildOfferedClasses,
  formatTrialDay,
  OFFERED_CLASSES_ANCHOR,
  type OfferedLevel,
} from './offeredClasses';
import { usePublicShowFullness, type PublicClassState } from './publicFullness';
import { usePublicClassJudge } from './publicJudges';

const STATE_LABEL: Record<PublicClassState, string> = {
  full: 'Full',
  waitlist: 'Waitlist only',
};

/** MYK9-3368: inherits the host's colour and font, like the rest of the section. */
function StateTag({ state }: { state: PublicClassState }) {
  return (
    <span
      data-testid="offered-class-state"
      style={{
        // A soft grey tint: shows on all eight styles and on browsers without color-mix().
        background: 'rgba(128, 128, 128, 0.16)',
        // Invisible, except in forced-colors mode, where the tint is dropped.
        border: '1px solid transparent',
        borderRadius: '999px',
        padding: '0.1em 0.65em',
        marginLeft: '0.4em',
        fontSize: '0.85em',
        fontWeight: 600,
        // Some styles set their lists in capitals.
        textTransform: 'none',
        whiteSpace: 'nowrap',
      }}
    >
      {STATE_LABEL[state]}
    </span>
  );
}

/** A level with no name renders as the element alone; a split level reads "Novice A, B". */
function LevelLabel({ level: { level, sections, state, sectionStates } }: { level: OfferedLevel }) {
  return (
    <>
      {level}
      {sections.map((section, index) => (
        <Fragment key={section}>
          {index === 0 ? (level ? ' ' : '') : ', '}
          {section}
          {sectionStates?.[section] && <StateTag state={sectionStates[section]} />}
        </Fragment>
      ))}
      {state && <StateTag state={state} />}
    </>
  );
}

function Levels({ levels }: { levels: OfferedLevel[] }) {
  return (
    <span>
      {levels
        .filter(level => level.level || level.sections.length > 0 || level.state)
        .map((level, index) => (
          <Fragment key={`${level.level} ${level.sections.join()}`}>
            {index > 0 && ' · '}
            <LevelLabel level={level} />
          </Fragment>
        ))}
    </span>
  );
}

function JudgeLine({ children }: { children: string }) {
  return (
    <div data-testid="offered-classes-judge" style={{ fontSize: '0.9em', opacity: 0.8 }}>
      {children}
    </div>
  );
}

interface OfferedClassesSectionProps {
  show: Show | null | undefined;
  /** Per-theme tuning from the hosting landing (borders, spacing, fonts). */
  className?: string;
  style?: CSSProperties;
  /** Heading text. Each landing styles its own heads, so this stays plain. */
  title?: string;
}

// INTENT: answer "is this show worth entering?" for a signed-out exhibitor, in the
// premium itself, before they commit to the Enter CTA (UX-P2-04-EXP). Grouped by
// trial, with its date, because a show runs several trials and often more than one
// on the same day — the exhibitor has to know which trial to enter, not just that
// the element runs somewhere that weekend. This is the surface `SeeClassesLink`
// points at; before it existed that link sent cold visitors out to the trial
// details page, and only ever to the FIRST trial.
//
// Eight bespoke-themed landings host this one component rather than each
// implementing its own — MYK9-259 is what the alternative costs, where four of
// eight styles silently could not render awards/house-rules. So it ships as
// semantic structure that inherits `currentColor` and the host's font, with
// `className`/`style` for per-theme tuning.
export function OfferedClassesSection({
  show,
  className,
  style,
  title = 'Classes offered',
}: OfferedClassesSectionProps) {
  const fullness = usePublicShowFullness(show);
  const judgeOf = usePublicClassJudge(show?.id ?? '');
  const trials = buildOfferedClasses(show, fullness.classes, judgeOf);
  const ref = useRef<HTMLElement>(null);

  // A cold load of `/shows/:id#offered-classes` cannot scroll itself: the
  // browser resolves the hash while the landing is still fetching, so the
  // target does not exist yet and the visitor lands at the top of the page.
  // Clicking the in-page link is unaffected. This catches up once, on the
  // render where the section first exists, so a shared or bookmarked link
  // arrives where it says it will.
  const settled = useRef(false);
  useEffect(() => {
    if (settled.current) return;
    if (!ref.current) return;
    if (window.location.hash !== `#${OFFERED_CLASSES_ANCHOR}`) return;
    settled.current = true;
    ref.current.scrollIntoView();
  }, [trials.length]);

  // Render nothing rather than an empty shell: a show whose classes are not
  // published yet should not advertise a blank section on its public premium.
  if (trials.length === 0) return null;

  return (
    <section
      ref={ref}
      id={OFFERED_CLASSES_ANCHOR}
      data-testid="offered-classes-section"
      aria-labelledby={`${OFFERED_CLASSES_ANCHOR}-heading`}
      className={className}
      style={{ color: 'currentColor', ...style }}
    >
      <h2 className="landing-shared-heading" id={`${OFFERED_CLASSES_ANCHOR}-heading`}>
        {title}
      </h2>

      {trials.map(trial => (
        <div
          key={trial.trialId}
          data-testid="offered-classes-trial"
          // Spacing is in `em` throughout, never px: each landing sets its own
          // type scale, so relative units keep the rhythm proportional instead
          // of imposing one style's spacing on the other seven.
          style={{ marginTop: '1.75em' }}
        >
          <h3 style={{ fontSize: '1.15em', marginBottom: '0.5em' }}>
            {trial.trialName}
            {/* A show routinely runs more than one trial on the same day — the
                seeded Heartland show runs three on the Sunday, across three
                registries. The name alone does not always separate them, so the
                date is part of the identity here, not decoration. */}
            {formatTrialDay(trial.date) && (
              <span style={{ fontWeight: 'normal', opacity: 0.75 }}>
                {' · '}
                {formatTrialDay(trial.date)}
              </span>
            )}
          </h3>

          {trial.judgeLine && <JudgeLine>{trial.judgeLine}</JudgeLine>}

          <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {trial.elements.map(element => (
              <li
                key={element.element}
                data-testid="offered-classes-element"
                style={{ marginBottom: '0.35em' }}
              >
                <strong>{element.element}</strong>{' '}
                {element.judgeGroups ? (
                  element.judgeGroups.map(group => (
                    <div key={group.key} style={{ marginTop: '0.25em' }}>
                      <Levels levels={group.levels} />
                      <JudgeLine>{group.judgeLine}</JudgeLine>
                    </div>
                  ))
                ) : (
                  <Levels levels={element.levels} />
                )}
                {element.judgeLine && <JudgeLine>{element.judgeLine}</JudgeLine>}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
