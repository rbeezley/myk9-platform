import { GazetteSectionHead } from '../../components/GazetteSectionHead';
import { GazetteClassifiedBox } from '../../components/GazetteClassifiedBox';
import type { GazetteAccommodation } from '../types';

interface ClassifiedsSectionProps {
  accommodations: GazetteAccommodation[];
  hospitalityNotes: string | null;
  awardsDescription: string | null;
  houseRulesNotes: string | null;
}

export function ClassifiedsSection({
  accommodations,
  hospitalityNotes,
  awardsDescription,
  houseRulesNotes,
}: ClassifiedsSectionProps) {
  const cards: Array<{
    key: string;
    category: string;
    title: React.ReactNode;
    body: React.ReactNode;
    meta: string | null;
  }> = [];

  accommodations.forEach((a, i) => {
    cards.push({
      key: `accom-${i}`,
      category: a.type ?? 'Listing',
      title: a.name,
      body: (
        <>
          {a.address && <div>{a.address}</div>}
          {a.description && <p className="mt-1">{a.description}</p>}
        </>
      ),
      meta: a.phone ?? null,
    });
  });

  if (hospitalityNotes) {
    cards.push({
      key: 'hospitality',
      category: 'On site',
      title: 'Hospitality',
      body: hospitalityNotes,
      meta: null,
    });
  }

  if (awardsDescription) {
    cards.push({
      key: 'awards',
      category: 'Awards',
      title: (
        <>
          Ribbons <em>&amp; trophies</em>
        </>
      ),
      body: awardsDescription,
      meta: null,
    });
  }

  if (houseRulesNotes) {
    cards.push({
      key: 'house-rules',
      category: 'House rules',
      title: 'Know before you go',
      body: houseRulesNotes,
      meta: null,
    });
  }

  if (!cards.length) return null;

  return (
    <section
      id="plan"
      className="mx-auto max-w-[1100px] border-b px-6 py-12 md:px-12 md:py-14"
      style={{ borderColor: 'var(--gz-ink)' }}
    >
      <GazetteSectionHead
        title={
          <>
            Lodging, <em>victuals &amp; vet</em>
          </>
        }
      />
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map(card => (
          <GazetteClassifiedBox
            key={card.key}
            category={card.category}
            title={card.title}
            body={card.body}
            meta={card.meta}
          />
        ))}
      </div>
    </section>
  );
}
