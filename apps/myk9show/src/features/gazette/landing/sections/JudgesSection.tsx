import { GazetteSectionHead } from '../../components/GazetteSectionHead';
import type { GazetteJudge } from '../types';

interface JudgesSectionProps {
  judges: GazetteJudge[];
}

export function JudgesSection({ judges }: JudgesSectionProps) {
  if (!judges.length) return null;

  return (
    <section
      id="judges"
      className="mx-auto max-w-[1100px] border-b px-6 py-12 md:px-12 md:py-14"
      style={{ borderColor: 'var(--gz-ink)' }}
    >
      <GazetteSectionHead title={judges.length === 1 ? 'The judge' : 'The judges'} />
      <div
        className={
          judges.length === 1
            ? 'mx-auto grid max-w-[580px] grid-cols-1 gap-12'
            : 'grid grid-cols-1 gap-12 sm:grid-cols-2'
        }
      >
        {judges.map(judge => (
          <article key={judge.id} className="pt-3" style={{ borderTop: '3px solid var(--gz-ink)' }}>
            {judge.trials.length > 0 && (
              <div className="gz-label mb-2">
                {judge.trials.join(' · ')}
                {judge.hall && <> · {judge.hall}</>}
              </div>
            )}
            <h3
              className="mb-1"
              style={{
                fontFamily: "'Playfair Display', Georgia, serif",
                fontWeight: 900,
                fontSize: 'clamp(24px, 3vw, 32px)',
                letterSpacing: '-0.015em',
                lineHeight: 1.0,
                color: 'var(--gz-ink)',
              }}
            >
              {judge.name}
            </h3>
            {judge.city && (
              <div
                className="mb-3"
                style={{
                  fontFamily: "'Playfair Display', Georgia, serif",
                  fontStyle: 'italic',
                  fontSize: 16,
                  color: 'var(--gz-brown)',
                }}
              >
                of {judge.city}
              </div>
            )}
            {judge.bio && (
              <p
                style={{
                  fontFamily: "'Source Serif 4', Georgia, serif",
                  fontSize: 14,
                  lineHeight: 1.6,
                  color: 'var(--gz-soft)',
                }}
              >
                {judge.bio}
              </p>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
