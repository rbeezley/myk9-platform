// Shared body for both AKC and UKC. The 'org' prop is the seam for future org-specific divergence; today both orgs render identically.
import { JudgeGridTable } from '../JudgeGridTable';
import type { ReactNode } from 'react';
import { judgeBlockText } from './judgeLine';
import { Page, Text, View } from '@react-pdf/renderer';
import type { GeneratedPremium } from '../../../../types/premium-types';
import { buildStyles, resolveTokens } from '../pdfStyles';
import { FeeBoxes, RunningHeader } from './inside';
import { bannerPdfColors } from '../bannerColors';
import { MonogramRunningHeader } from './MonogramRunningHeader';
import { SectionDivider } from '../SectionDivider';
import { PdfFooter } from '../PdfFooter';
import { buildPremiumFacts } from '../../premiumFacts';

interface Props {
  data: GeneratedPremium;
  org: 'AKC' | 'UKC' | 'ASCA';
  inkSaver?: boolean;
}

type SectionProps = {
  divider: ReactNode;
  title: string;
  s: ReturnType<typeof buildStyles>;
  children: ReactNode;
};

/** A short section (divider, heading and body) stays whole: it moves to the next page rather than splitting. */
function VenueEntry({
  e,
  s,
}: {
  e: { name: string; detail: string };
  s: ReturnType<typeof buildStyles>;
}) {
  return (
    <View>
      {e.name !== '' && <Text style={s.trialTitle}>{e.name}</Text>}
      {e.detail !== '' && <Text style={s.body}>{e.detail}</Text>}
    </View>
  );
}

function Section({ divider, title, s, children }: SectionProps) {
  return (
    <View wrap={false}>
      {divider}
      <Text style={s.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

/**
 * Standard body — the section-stacked layout used by every style whose
 * `bodyLayout === 'standard'`. Shared between AKC and UKC; the `org` prop
 * is the seam where future org-specific divergence will land — now also
 * driving registry-aware class ordering (Phase 5b).
 */
export function StandardBody({ data, org, inkSaver = false }: Props) {
  const banner = data.style === 'banner' ? bannerPdfColors(data, inkSaver) : null;
  const s = buildStyles(data.style, { inkSaver, accent: banner?.accent });
  const t = resolveTokens(data.style, { inkSaver, accent: banner?.accent });
  const divider = <SectionDivider style={data.style} tokens={t} />;
  const f = buildPremiumFacts(data, org);
  const { secretary, chair, trials } = f;
  // An empty secretary prints no heading either (MYK9-2053).
  const hasSecretary = Boolean(
    secretary.name || secretary.email || secretary.phone || secretary.mailingAddress
  );

  const trialsHeading = (
    <>
      {divider}
      <Text style={s.sectionTitle}>Trials &amp; Judges</Text>
    </>
  );

  const { borderTopWidth, borderTopColor, paddingTop } = s.trialBlock;
  const firstTrialRule = { borderTopWidth, borderTopColor, paddingTop };

  return (
    <Page size="LETTER" style={s.page}>
      <PdfFooter style={data.style} color={t.secondaryColor} />
      {data.style === 'magazine' && <RunningHeader facts={f} tokens={t} />}
      {data.style === 'heritage' && <RunningHeader facts={f} tokens={t} ruleWidth={0.75} />}
      {(data.style === 'gazette' || data.style === 'headline') && (
        <RunningHeader facts={f} tokens={t} />
      )}
      {banner && (
        <RunningHeader facts={f} tokens={t} band={{ fill: banner.band, text: banner.onBand }} />
      )}
      {data.style === 'monogram' && <MonogramRunningHeader data={data} facts={f} tokens={t} />}
      <Text style={s.sectionTitle}>Entry Information</Text>
      {['magazine', 'monogram', 'heritage', 'gazette', 'headline', 'banner'].includes(
        data.style
      ) ? (
        <FeeBoxes facts={f} tokens={t} inkSaver={inkSaver} fill={banner?.fill} />
      ) : (
        <View style={s.pullQuoteRow}>
          <View style={s.pullQuoteCell}>
            <Text style={s.pullQuoteValue}>${f.fees.preEntry ?? '—'}</Text>
            <Text style={s.pullQuoteLabel}>Pre-Entry Fee</Text>
          </View>
          {f.fees.dayOf !== null && (
            <View style={s.pullQuoteCell}>
              <Text style={s.pullQuoteValue}>${f.fees.dayOf}</Text>
              <Text style={s.pullQuoteLabel}>Day-Of Fee</Text>
            </View>
          )}
          <View style={s.pullQuoteCell}>
            {/* Methods are words, not a figure: the display size wraps them over four lines. */}
            <Text style={{ ...s.pullQuoteValue, fontSize: 12, lineHeight: 1.4, paddingTop: 8 }}>
              {f.fees.paymentMethods.join(' · ') || '—'}
            </Text>
            <Text style={s.pullQuoteLabel}>Accepted Payment</Text>
          </View>
        </View>
      )}

      {f.entry.opens && (
        <View style={s.row}>
          <Text style={s.label}>Entry Opens</Text>
          <Text style={s.value}>{f.entry.opens}</Text>
        </View>
      )}
      {f.entry.closes && (
        <View style={s.row}>
          <Text style={s.label}>Entry Closes</Text>
          <Text style={s.value}>{f.entry.closes}</Text>
        </View>
      )}
      {f.entry.dayOfEntries && (
        <View style={s.row}>
          <Text style={s.label}> </Text>
          <Text style={s.value}>{f.entry.dayOfEntries}</Text>
        </View>
      )}
      {f.entry.drawPeriod && (
        <View style={s.row}>
          <Text style={s.label}>Random Draw</Text>
          <Text style={s.value}>{f.entry.drawPeriod}</Text>
        </View>
      )}

      {/* INTENT: Online via myK9Show is the primary (and revenue-generating)
          entry method — the bold value below makes that prominent across every
          standard-layout style. Mail is listed only as a backup option. */}
      <View style={s.row}>
        <Text style={s.label}>Entry Method</Text>
        <Text style={{ ...s.value, fontWeight: 700 }}>Online entries via myK9Show</Text>
      </View>
      {f.recordingFee && (
        <View style={s.row}>
          <Text style={s.label}> </Text>
          <Text style={s.value}>{f.recordingFee}</Text>
        </View>
      )}
      {f.entryLimit && (
        <View style={s.row}>
          <Text style={s.label}> </Text>
          <Text style={s.value}>{f.entryLimit}</Text>
        </View>
      )}
      {f.classChanges && (
        <View style={s.row}>
          <Text style={s.label}> </Text>
          <Text style={s.value}>{f.classChanges}</Text>
        </View>
      )}
      {f.showTerms.map(term => (
        <View key={term.label} style={s.row}>
          <Text style={s.label}>{term.label}</Text>
          <Text style={s.value}>{term.text}</Text>
        </View>
      ))}
      {f.withdrawalPolicy && (
        <View style={s.row}>
          <Text style={s.label}>{f.withdrawalPolicy.label}</Text>
          <Text style={s.value}>{f.withdrawalPolicy.text}</Text>
        </View>
      )}
      {f.scoutingStatement && (
        <View style={s.row}>
          <Text style={s.label}>{f.scoutingStatement.label}</Text>
          <Text style={s.value}>{f.scoutingStatement.text}</Text>
        </View>
      )}

      {hasSecretary && (
        <Section divider={divider} title="Trial Secretary" s={s}>
          {secretary.name && (
            <View style={s.row}>
              <Text style={s.label}>Name</Text>
              <Text style={s.value}>{secretary.name}</Text>
            </View>
          )}
          {secretary.email && (
            <View style={s.row}>
              <Text style={s.label}>Email</Text>
              <Text style={s.value}>{secretary.email}</Text>
            </View>
          )}
          {secretary.phone && (
            <View style={s.row}>
              <Text style={s.label}>Phone</Text>
              <Text style={s.value}>{secretary.phone}</Text>
            </View>
          )}
          {secretary.mailingAddress && (
            <View style={s.row}>
              <Text style={s.label}>Address</Text>
              <Text style={s.value}>{secretary.mailingAddress}</Text>
            </View>
          )}
        </Section>
      )}

      {chair && (
        <Section divider={divider} title="Trial Chairman" s={s}>
          <View style={s.row}>
            <Text style={s.label}>Name</Text>
            <Text style={s.value}>{chair.name}</Text>
          </View>
          {chair.email && (
            <View style={s.row}>
              <Text style={s.label}>Email</Text>
              <Text style={s.value}>{chair.email}</Text>
            </View>
          )}
          {chair.phone && (
            <View style={s.row}>
              <Text style={s.label}>Phone</Text>
              <Text style={s.value}>{chair.phone}</Text>
            </View>
          )}
          {chair.mailingAddress && (
            <View style={s.row}>
              <Text style={s.label}>Address</Text>
              <Text style={s.value}>{chair.mailingAddress}</Text>
            </View>
          )}
        </Section>
      )}

      {f.officers.length > 0 && (
        <Section divider={divider} title="Club Officers" s={s}>
          {f.officers.map(o => (
            <View key={`${o.title}-${o.name}`} style={s.row}>
              <Text style={s.label}>{o.title}</Text>
              <Text style={s.value}>{o.name}</Text>
            </View>
          ))}
        </Section>
      )}

      {f.committee.length > 0 && (
        <Section divider={divider} title="Event Committee" s={s}>
          <Text style={s.body}>{f.committee.join(', ')}</Text>
        </Section>
      )}

      {trials.length === 0 && trialsHeading}
      {trials.map((trial, i) => (
        <View key={i} style={i === 0 ? { marginBottom: s.trialBlock.marginBottom } : s.trialBlock}>
          {/* A trial's name, date and event number never sit alone at a page bottom. */}
          <View wrap={false} minPresenceAhead={90}>
            {/* The section heading sits inside the first trial's head, so it cannot orphan. */}
            {i === 0 && (
              <>
                {trialsHeading}
                {/* The first trial's rule goes under the heading, not above it. */}
                <View style={firstTrialRule} />
              </>
            )}
            <Text style={s.trialTitle}>
              {data.style === 'monogram' && (
                <Text style={{ fontStyle: 'italic', color: t.secondaryColor }}>{`${i + 1}  `}</Text>
              )}
              {['heritage', 'gazette', 'headline', 'banner'].includes(data.style) && (
                <Text style={{ color: t.accentDeep ?? t.accentColor }}>{`${i + 1}  `}</Text>
              )}
              {['monogram', 'heritage', 'gazette', 'headline', 'banner'].includes(data.style) ? (
                <Text>{trial.name}</Text>
              ) : (
                trial.name
              )}
            </Text>
            <View style={s.row}>
              <Text style={s.label}>Date</Text>
              <Text style={s.value}>
                {trial.date}
                {trial.startTime ? ` at ${trial.startTime}` : ''}
              </Text>
            </View>
            {trial.eventNumber && (
              <View style={s.row}>
                <Text style={s.label}>Event #</Text>
                <Text style={s.value}>{trial.eventNumber}</Text>
              </View>
            )}
          </View>
          {trial.judges.map((j, ji) => (
            <View key={ji} style={s.row} wrap={false}>
              <Text style={s.label}>{ji === 0 ? 'Judge' : ''}</Text>
              <Text style={s.value}>{judgeBlockText(j, trial)}</Text>
            </View>
          ))}
          {trial.judgeGrid && (
            <JudgeGridTable grid={trial.judgeGrid} textStyle={s.body} borderColor={t.accentColor} />
          )}
          {!trial.judgeGrid && trial.classLabels.length > 0 && (
            <View style={s.row} wrap={false}>
              <Text style={s.label}>Classes</Text>
              <Text style={s.value}>{trial.classLabels.join(', ')}</Text>
            </View>
          )}
          {trial.classFees && (
            <View style={s.row}>
              <Text style={s.label}> </Text>
              <Text style={s.value}>{trial.classFees}</Text>
            </View>
          )}
          {trial.waitlist && (
            <View style={s.row}>
              <Text style={s.label}> </Text>
              <Text style={s.value}>{trial.waitlist}</Text>
            </View>
          )}
        </View>
      ))}

      {f.showHours.trim() && (
        <>
          <View wrap={false} minPresenceAhead={60}>
            {divider}
            <Text style={s.sectionTitle}>Show Hours</Text>
          </View>
          <Text style={s.body}>{f.showHours}</Text>
        </>
      )}

      {f.trialInformation.trim() && (
        <>
          <View wrap={false} minPresenceAhead={60}>
            {divider}
            <Text style={s.sectionTitle}>Trial Information</Text>
          </View>
          <Text style={s.body}>{f.trialInformation}</Text>
        </>
      )}

      {f.vetClinic && (
        <Section divider={divider} title="Veterinary Services" s={s}>
          <Text style={s.body}>{f.vetClinic.name}</Text>
          <Text style={s.body}>{f.vetClinic.address}</Text>
          <Text style={s.body}>{f.vetClinic.phone}</Text>
        </Section>
      )}

      {f.accommodations.length > 0 && (
        <>
          <View wrap={false} minPresenceAhead={80}>
            {divider}
            <Text style={s.sectionTitle}>Accommodations</Text>
          </View>
          {f.accommodations.map((a, i) => (
            <Text key={i} style={s.body} wrap={false}>
              {[a.name, a.address, a.phone].filter(Boolean).join(' · ')}
            </Text>
          ))}
        </>
      )}

      {f.venueExtras.map(block => (
        // A short first entry stays with its heading. A long one (directions run to 4,000 characters) must be free to
        // continue on the next page, or an unbreakable box taller than a page is cut off; the heading alone then
        // keeps room for a few lines after it.
        <View key={block.title}>
          {block.entries[0].detail.length > 300 ? (
            <View wrap={false} minPresenceAhead={100}>
              {divider}
              <Text style={s.sectionTitle}>{block.title}</Text>
            </View>
          ) : (
            <View wrap={false} minPresenceAhead={100}>
              {divider}
              <Text style={s.sectionTitle}>{block.title}</Text>
              <VenueEntry e={block.entries[0]} s={s} />
            </View>
          )}
          {block.entries.slice(block.entries[0].detail.length > 300 ? 0 : 1).map(e => (
            <VenueEntry key={e.name + e.detail} e={e} s={s} />
          ))}
        </View>
      ))}

      {f.hospitalityNotes && (
        <>
          <View wrap={false} minPresenceAhead={60}>
            {divider}
            <Text style={s.sectionTitle}>Hospitality</Text>
          </View>
          <Text style={s.body}>{f.hospitalityNotes}</Text>
        </>
      )}

      {f.awardsDescription && (
        <>
          <View wrap={false} minPresenceAhead={60}>
            {divider}
            <Text style={s.sectionTitle}>Awards</Text>
          </View>
          <Text style={s.body}>{f.awardsDescription}</Text>
        </>
      )}

      {f.additionalNotes && (
        <>
          <View wrap={false} minPresenceAhead={60}>
            {divider}
            <Text style={s.sectionTitle}>Additional Information</Text>
          </View>
          <Text style={s.body}>{f.additionalNotes}</Text>
        </>
      )}
      {f.sportRules.length > 0 && (
        <>
          {f.sportRules.map((rule, i) => (
            <View key={rule.label} style={s.trialBlock} wrap={false}>
              {i === 0 && (
                <>
                  {divider}
                  <Text style={s.sectionTitle}>Rules &amp; Procedures</Text>
                </>
              )}
              <Text style={s.trialTitle}>{rule.label}</Text>
              <Text style={s.body}>{rule.text}</Text>
            </View>
          ))}
        </>
      )}
    </Page>
  );
}
