import { GazetteDropCap } from '../../components/GazetteDropCap';
import { GazetteSectionHead } from '../../components/GazetteSectionHead';

interface WelcomeSectionProps {
  welcomeText: string | null;
  trialChairName: string | null;
  trialChairTitle: string | null;
}

/** The club's own welcome, set as a newspaper column. Nothing is printed without one. */
export function WelcomeSection({
  welcomeText,
  trialChairName,
  trialChairTitle,
}: WelcomeSectionProps) {
  const [first, ...rest] = (welcomeText ?? '').split(/\n\n+/).filter(p => p.trim());
  if (!first) return null;

  return (
    <section id="welcome" className="gz-section">
      <GazetteSectionHead title="From the trial committee" />
      <div className="gz-columns">
        <GazetteDropCap>{first}</GazetteDropCap>
        {rest.map((p, i) => (
          <p key={i}>{p}</p>
        ))}
        {trialChairName && (
          <p className="gz-signature">
            <em>{trialChairName}</em>
            {trialChairTitle ? `, ${trialChairTitle}` : ''}
          </p>
        )}
      </div>
    </section>
  );
}
