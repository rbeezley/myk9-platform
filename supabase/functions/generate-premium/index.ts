import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.49.1';

import { handle } from '../_shared/http/handler.ts';
import { MYK9SHOW_ORIGINS } from '../_shared/http/cors.ts';
import { publishedNarratives } from './publishedNarratives.ts';
import { HttpError } from '../_shared/http/responses.ts';
import {
  pickPremiumOfficial,
  PREMIUM_OFFICIALS_SELECT,
  type PremiumOfficialRow,
} from './showOfficialsRow.ts';
import { narrativesForResponse } from './premiumNarratives.ts';
import { premiumPublicFields } from './premiumPublicFields.ts';
import {
  matchVenueProfileKey,
  resolveVenueInfo,
  resolveVenueSupplemental,
  type VenueProfileRow,
} from '../_shared/venueProfile.ts';
import {
  PREMIUM_JUDGE_ASSIGNMENTS_SELECT,
  premiumTrialJudges,
  type PremiumJudgeAssignmentRow,
} from './trialJudges.ts';
import { resolvePremiumGenerationAuthorization } from './authz.ts';
import {
  buildPremiumWithdrawalRow,
  PREMIUM_CLUB_WITHDRAWAL_COLUMNS,
  PREMIUM_SHOW_WITHDRAWAL_COLUMNS,
} from './withdrawalPolicyRow.ts';
import {
  livePremiumClasses,
  livePremiumTrials,
  type PremiumScheduleTrialRow,
} from './liveTrials.ts';
import { premiumTemplateTrialType } from './showSummary.ts';
import { showTimeZoneFromTrials, type ShowTrialZoneRow } from '../_shared/firstTrialTimeZone.ts';
import { resolvePremiumStyle, SHOW_STYLE_COLUMN } from './premiumStyle.ts';

interface GeneratePremiumPayload {
  show_id?: string;
}

handle<GeneratePremiumPayload>(
  { auth: 'jwt', origins: MYK9SHOW_ORIGINS },
  async ({ req, body, user }) => {
    if (!user) {
      throw new HttpError(401, 'Unauthorized');
    }

    // Step 3: Create user-scoped client for reads that should respect RLS.
    // The envelope's `supabase` is service-role and bypasses RLS, so we build a
    // user-scoped client here using the caller's Authorization header.
    const authHeader = req.headers.get('authorization')!;
    const userClient = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: authHeader } } }
    );

    // Step 5: Validate request body
    const { show_id } = body;
    if (!show_id) {
      throw new HttpError(400, 'show_id is required');
    }

    // Step 5b: Authorize BEFORE the show fetch — a denied caller costs one round trip. See authz.ts for why the old "RLS gates the show fetch" reasoning
    // was wrong (SA-2026-07-29-11 / MYK9-125).
    const authz = await resolvePremiumGenerationAuthorization({
      user,
      showId: show_id,
      client: userClient,
    });

    if (!authz.authorized) {
      if (authz.reason === 'check-failed') {
        console.error('Premium authorization check failed:', { show_id });
      }
      throw new HttpError(
        403,
        authz.reason === 'anonymous'
          ? 'Premium generation requires a full account'
          : 'Not authorized to generate a premium for this show'
      );
    }

    // Step 6: Fetch show data with nested relations. Authorization already
    // happened above; a miss here is a genuine not-found.
    const { data: show, error: showError } = await userClient
      .from('shows')
      // The venue columns feed showPublicFacts (MYK9-2635): the printed venue and the
      // narratives' venue line follow the same rule as the public page and the emails.
      .select(
        `
        id, name, organization, start_date, end_date, location, venue_name, address, city, state, zip_code, ${SHOW_STYLE_COLUMN},
        entry_open_date, entry_close_date, entry_open_time, entry_close_time, pre_entry_fee, day_of_show_fee, junior_handler_fee,
        accept_check_payments, accept_cash_payments, max_total_entries, club_id, experience_published_content, accent_color, logo_url,
        allow_waitlist, allow_class_changes_after_close, accepts_day_of_entries, early_discount_ends_on, waitlist_limit, waitlist_close_date, waitlist_close_time,
        entry_method, draw_close_date, draw_close_time, draw_held_on, draw_held_time, draw_held_place,
        asca_sanction_status, scents_by_level, spectators_policy, photographer_contact,
        ${PREMIUM_SHOW_WITHDRAWAL_COLUMNS},
        clubs(name, logo_url, accent_color, ${PREMIUM_CLUB_WITHDRAWAL_COLUMNS}),
        trials(
          id, name, date, timezone, planned_start_time, event_number, trial_type, registry_id, status,
          deleted_at,
          classes(id, name, level, element, section, status, deleted_at, entry_fee, allow_waitlist)
        )
      `
      )
      .eq('id', show_id)
      .single();

    if (showError || !show) {
      console.error('Show fetch failed:', { show_id, showError });
      throw new HttpError(404, 'Show not found');
    }

    // MYK9-3091: once the draw has run, its recorded draw period end is printed as it stands.
    const drawRan = show.entry_method === 'random_draw' && (await hasDrawRun(userClient, show_id));

    // Step 7: Reject unsupported organizations early (MYK9-2225 added ASCA).
    const showOrg = (show.organization as string | null) ?? null;
    if (showOrg !== 'AKC' && showOrg !== 'UKC' && showOrg !== 'ASCA') {
      throw new HttpError(
        400,
        `Premium generation is only supported for AKC, UKC and ASCA shows (got: ${showOrg ?? 'null'})`
      );
    }

    // Step 7a: The judges, read for the whole show and matched to each trial by class
    // (MYK9-2056). Class-level rows from set_class_judge carry no trial_id, so a nested
    // trials(judge_assignments(...)) embed drops them.
    const { data: judgeRows, error: judgesError } = await userClient
      .from('judge_assignments')
      .select(PREMIUM_JUDGE_ASSIGNMENTS_SELECT)
      .eq('show_id', show_id)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true });
    if (judgesError) {
      throw new HttpError(500, 'Failed to resolve show judges');
    }
    const judgeAssignments = (judgeRows ?? []) as unknown as PremiumJudgeAssignmentRow[];

    // Step 7b: The Trial Secretary and Trial Chair, from show_officials (MYK9-2056). The
    // Personnel tab writes there; the show-scoped user_roles rows this used to read were retired
    // by migration 20260830240000, so the premium printed no secretary and no chair.
    const { data: officialRows, error: officialsError } = await userClient
      .from('show_officials')
      .select(PREMIUM_OFFICIALS_SELECT)
      .eq('show_id', show_id)
      .in('role', ['secretary', 'chairman']);
    if (officialsError) {
      throw new HttpError(500, 'Failed to resolve show officials');
    }
    const officials = (officialRows ?? []) as unknown as PremiumOfficialRow[];
    const secretaryOfficial = pickPremiumOfficial(officials, 'secretary');
    const secretaryName = secretaryOfficial?.name ?? null;
    const secretaryEmail = secretaryOfficial?.email ?? null;
    const secretaryPhone = secretaryOfficial?.phone ?? null;
    const secretaryMailingAddress = secretaryOfficial?.mailingAddress ?? null;
    const chairman = pickPremiumOfficial(officials, 'chairman');

    // Step 8: Template resolution — find best matching template for this show's trial type
    const { data: templates } = await userClient
      .from('club_premium_templates')
      .select('*')
      .eq('club_id', show.club_id)
      // MYK9-2286: the same order the app's checklist reads them in (getClubPremiumTemplates),
      // so both pick the same template when a club has several of one trial type.
      .order('is_default', { ascending: false })
      .order('name')
      .order('id');

    const trialType = premiumTemplateTrialType(show.trials);
    const template =
      (templates ?? []).find(
        (t: { trial_type: string | null; is_default: boolean }) =>
          t.trial_type === trialType && t.trial_type !== null
      ) ??
      (templates ?? []).find((t: { is_default: boolean }) => t.is_default) ??
      null;

    // Step 9: the narratives are built from the show's facts, with no model call (MYK9-2055). A
    // section a secretary already published keeps its text, edits included.
    // `builtNarratives` is what the facts build today, kept or not (MYK9-2280).
    const { narratives, builtNarratives } = narrativesForResponse(
      publishedNarratives(show.experience_published_content, showOrg),
      show
    );

    // Step 10: Assemble and return GeneratedPremium. The schedule prints live trials only
    // (MYK9-2044): a cancelled or soft-deleted trial is not advertised.
    const liveTrials = livePremiumTrials(
      show.trials as PremiumScheduleTrialRow[] | null
    ) as unknown as Array<{
      id: string;
      name: string;
      date: string;
      planned_start_time: string | null;
      event_number: string | null;
      trial_type: string | null;
      classes: Array<{
        id: string;
        name: string;
        level: string | null;
        element: string | null;
        section: string | null;
        status: string | null;
        deleted_at: string | null;
        entry_fee: number | null;
        allow_waitlist: boolean | null;
      }>;
    }>;
    const trials = liveTrials.map(trial => ({
      name: trial.name,
      date: trial.date,
      startTime: trial.planned_start_time,
      eventNumber: trial.event_number,
      type: trial.trial_type ?? '',
      judges: premiumTrialJudges(judgeAssignments, trial, liveTrials),
      classes: livePremiumClasses(trial.classes).map(cls => ({
        element: cls.element ?? '',
        level: cls.level ?? '',
        section: cls.section,
        // MYK9-2231: the label of a class with no element or level.
        name: cls.name ?? null,
        // MYK9-2231: the class's own pre-entry fee and waitlist setting (null follows the show).
        entryFee: cls.entry_fee ?? null,
        allowWaitlist: cls.allow_waitlist ?? null,
      })),
    }));

    const clubData = show.clubs as {
      name: string;
      logo_url: string | null;
      accent_color: string | null;
    } | null;
    // MYK9-2635: the club and venue every public surface prints (null when unknown).
    const publicFields = premiumPublicFields(show, clubData);

    // MYK9-3128: what depends on where the trial is held (the vet, the hotels) comes from the club's profile for
    // the show's venue; the template's own values stand in where the venue has none.
    // The show editor saves the venue as the show's Location, so a profile matches on the venue name, then the
    // Location. A failed read stops the premium: printing the template's contacts for another venue is worse.
    const { data: profileRows, error: profileError } = show.club_id
      ? await userClient
          .from('club_venue_profiles')
          .select(
            'venue_key, vet_clinic_name, vet_clinic_address, vet_clinic_phone, accommodations, emergency_line, hospitals, campgrounds, restaurants, directions'
          )
          .eq('club_id', show.club_id)
      : { data: [], error: null };
    if (profileError) throw new HttpError(500, 'Could not read the venue profiles');
    const profiles = (profileRows ?? []) as Array<VenueProfileRow & { venue_key: string }>;
    const venueProfileKey = matchVenueProfileKey(
      profiles.map(p => p.venue_key),
      { venueName: show.venue_name as string | null, location: show.location as string | null }
    );
    const venueProfile = venueProfileKey
      ? (new Map(profiles.map(p => [p.venue_key, p])).get(venueProfileKey) ?? null)
      : null;
    const { vetClinic, accommodations } = resolveVenueSupplemental(
      template as Record<string, unknown> | null,
      venueProfile
    );
    const venueInfo = resolveVenueInfo(venueProfile);

    const resolvedStyle = resolvePremiumStyle(
      (show as Record<string, unknown>).style as string | null | undefined,
      (template as Record<string, unknown> | null)?.style as string | null | undefined
    );

    const result = {
      org: showOrg,
      style: resolvedStyle,
      templateId: (template as Record<string, unknown> | null)?.id ?? null,
      show: {
        name: show.name,
        startDate: show.start_date,
        endDate: show.end_date,
        venue: publicFields.venue,
        entryOpenDate: show.entry_open_date,
        entryCloseDate: show.entry_close_date,
        // MYK9-2678: the clock times and the zone they are read in (the first trial's, else
        // America/New_York: the rule the server uses to decide the window).
        entryOpenTime: show.entry_open_time,
        entryCloseTime: show.entry_close_time,
        entryWindowTimeZone: showTimeZoneFromTrials(show.trials as ShowTrialZoneRow[] | null),
        preEntryFee: show.pre_entry_fee,
        dayOfFee: show.day_of_show_fee,
        acceptChecks: show.accept_check_payments,
        acceptCash: show.accept_cash_payments,
        // MYK9-3722: the junior handler fee the premium states.
        juniorHandlerFee: show.junior_handler_fee ?? null,
        // MYK9-2220: the total entry limit a UKC premium states.
        maxTotalEntries: show.max_total_entries ?? null,
        // MYK9-2231: the show's waitlist default and its after-close class-change setting.
        allowWaitlist: show.allow_waitlist ?? null,
        allowClassChangesAfterClose: show.allow_class_changes_after_close ?? null,
        // MYK9-3065: whether the club takes day-of-trial entries (off prints "pre-entry only").
        acceptsDayOfEntries: show.accepts_day_of_entries ?? null,
        earlyDiscountEndsOn: show.early_discount_ends_on ?? null,
        // MYK9-3059: the wait list's size and closing moment (AKC Scent Work Ch. 3 s.20); null = unstated.
        waitlistLimit: show.waitlist_limit ?? null,
        waitlistCloseDate: show.waitlist_close_date ?? null,
        waitlistCloseTime: show.waitlist_close_time ?? null,
        // MYK9-3091: a random-draw show states its draw period; null = it ends when entries close.
        entryMethod: show.entry_method === 'random_draw' ? 'random_draw' : 'first_received',
        drawCloseDate: show.draw_close_date ?? null,
        drawCloseTime: show.draw_close_time ?? null,
        drawRan,
        // MYK9-3071: when and where the draw is held; null prints nothing.
        drawHeldOn: show.draw_held_on ?? null,
        drawHeldTime: show.draw_held_time ?? null,
        drawHeldPlace: show.draw_held_place ?? null,
        // MYK9-2290: the ASCA show-level facts (§1.5.2, §1.5.9, §1.5.19, §1.5.24); null prints nothing.
        ascaSanctionStatus: show.asca_sanction_status ?? null,
        scentsByLevel: show.scents_by_level ?? null,
        spectatorsPolicy: show.spectators_policy ?? null,
        photographerContact: show.photographer_contact ?? null,
        // MYK9-1976: raw policy columns; the app resolves the text exhibitors read.
        withdrawal: buildPremiumWithdrawalRow(show as Record<string, unknown>),
      },
      club: {
        name: publicFields.clubName,
        // The show's own logo first, as the public page and the email do.
        logoUrl: show.logo_url || clubData?.logo_url || null,
        // MYK9-3403: the show's own color, else the club's, as the public page reads it.
        accentColor: show.accent_color || clubData?.accent_color || null,
      },
      // From show_officials + people (Step 7b).
      secretary: {
        name: secretaryName,
        email: secretaryEmail,
        mailingAddress: secretaryMailingAddress,
        phone: secretaryPhone,
      },
      officials: {
        chairman,
      },
      trials,
      supplemental: {
        vetClinic,
        accommodations,
        venueInfo,
        coverImageUrl:
          ((template as Record<string, unknown> | null)?.cover_image_url as string | null) ?? null,
        hospitalityNotes:
          ((template as Record<string, unknown> | null)?.hospitality_notes as string | null) ??
          null,
        awardsDescription:
          ((template as Record<string, unknown> | null)?.awards_description as string | null) ??
          null,
        additionalNotes:
          ((template as Record<string, unknown> | null)?.additional_notes as string | null) ?? null,
        // MYK9-2291: the club-level ASCA facts (§1.5.18, §1.5.22); null prints nothing.
        limitedMobilityNotes:
          ((template as Record<string, unknown> | null)?.limited_mobility_notes as string | null) ??
          null,
        rvHookupNotes:
          ((template as Record<string, unknown> | null)?.rv_hookup_notes as string | null) ?? null,
      },
      narratives,
      builtNarratives,
    };

    return result;
  }
);

/** MYK9-3091: whether the show's random draw has run (draw_runs is readable by its managers). */
async function hasDrawRun(client: SupabaseClient, showId: string): Promise<boolean> {
  const { data, error } = await client
    .from('draw_runs')
    .select('show_id')
    .eq('show_id', showId)
    .limit(1);
  if (error) throw new HttpError(500, 'Could not read the draw state');
  return (data?.length ?? 0) > 0;
}
