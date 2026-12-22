import { GuideSection } from './GuideSection';

interface WelcomeSectionProps {
  welcomeText: string | null;
  trialChairName: string | null;
}

/** The club's own words, when the show holds any. */
export function WelcomeSection({ welcomeText, trialChairName }: WelcomeSectionProps) {
  if (!welcomeText) return null;
  const paragraphs = welcomeText
    .split(/\n\s*\n/)
    .map(paragraph => paragraph.trim())
    .filter(Boolean);

  return (
    <GuideSection id="welcome" title="Welcome">
      {paragraphs.map(paragraph => (
        <p key={paragraph}>{paragraph}</p>
      ))}
      {trialChairName && (
        <p>
          <strong>{trialChairName}</strong>, trial chair
        </p>
      )}
    </GuideSection>
  );
}
