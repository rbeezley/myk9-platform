import type { GeneratedPremium, PremiumStyle } from '@/types/premium-types';

type PremiumClass = GeneratedPremium['trials'][number]['classes'][number];

const LEVELS = ['Novice', 'Advanced', 'Excellent', 'Master'] as const;
const ELEMENTS = ['Container', 'Interior', 'Exterior', 'Buried'] as const;
const DAYS = [
  { name: 'Friday Trial', date: '2027-03-19', event: '2027001501' },
  { name: 'Saturday Trial', date: '2027-03-20', event: '2027001502' },
  { name: 'Sunday Trial', date: '2027-03-21', event: '2027001503' },
] as const;
/** One judge who works one day only, so a judge dropped from any single trial shows up. */
/** A class with no judge assigned, one per trial, whose label can only come from that trial's class list. */
export const UNASSIGNED_CLASS_PREFIX = 'Games';

export const GUEST_JUDGES = [
  'Emery Guestfriday',
  'Finley Guestsaturday',
  'Harper Guestsunday',
] as const;
const JUDGES = [
  'Alex Judgeone',
  'Blake Judgetwo',
  'Cameron Judgethree',
  'Devon Judgefour',
] as const;

/** One long paragraph; every sentence must reach the PDF whole. */
export const THREE_DAY_SHOW_HOURS =
  'Trial hours are Friday through Sunday, 8:00 am to 5:00 pm. Handler briefing is in the Main Hall at 8:30 am daily, and judging of the first dogs follows. Check in begins at 8:00 am each day in the Main Hall. Participants must check in 30 minutes before their first class to assure inclusion in the queue for each event. We will send more information about class order with the info sheet in the week before the trial.';

export const THREE_DAY_TRIAL_INFORMATION =
  'Sections A and B of Novice classes are different sections of the same class, and the hide location does not move between sections. Any dog may enter the Novice B classes. Only dogs who have not achieved a title in that element can enter Novice A classes. You must have earned a title in an element before moving to the next level for that element. If you accidentally enter an Advanced class but have not qualified in the Novice class for that element, any qualifying runs would not be counted toward an Advanced title. Move-ups between trials will be offered. A Scent Work Trial Class Transfer form must be completed by 5:00 pm for next-day move-ups. Forms will be available in the check-in area. Searches may be indoors, on matted, carpeted, wood, dirt, or tiled surfaces, or outdoors on grass, gravel, earth, concrete, or asphalt.';

export const THREE_DAY_AWARDS =
  'Placement ribbons will be awarded in each class: first place blue rosette, second place red rosette, third place yellow rosette, fourth place white rosette. Dark green flat ribbons will be awarded for a qualifying score. A new title or new level rosette will be awarded to all dog and handler teams finishing a title or level. Only teams who participate in all elements offered and qualify in each at the same level are eligible to win High in Trial. Any junior handler who earns two qualifying scores each day will earn a Junior Handler Award rosette.';

export const THREE_DAY_ADDITIONAL_NOTES =
  'It is not appropriate to visit the trial location prior to the trial date. Dogs must be on leash at all times on the trial grounds. Spectators are encouraged. The safety of the dog is our primary concern, and exhibitors alone are responsible for the behavior of their dogs and children.';

/** A made-up show shaped like a real multi-day scent work premium: 3 days, 4 judges plus a guest judge each day, 4 elements, all levels, ten hotels. Every name, address, phone and email here is invented. */
export function threeDayPremium(
  style: PremiumStyle,
  org: 'AKC' | 'UKC' | 'ASCA' = 'AKC'
): GeneratedPremium {
  return {
    org,
    style,
    templateId: null,
    show: {
      name: 'Prairie Hills Kennel Club Spring Scent Work Trial',
      startDate: '2027-03-19',
      endDate: '2027-03-21',
      venue: 'Riverbend Exhibition Hall, 1000 Example Way, Springfield, KS 66000',
      entryOpenDate: '2027-01-22',
      entryCloseDate: '2027-03-05',
      entryOpenTime: '08:00:00',
      entryCloseTime: '20:00:00',
      entryWindowTimeZone: 'America/Chicago',
      preEntryFee: 25,
      dayOfFee: null,
      acceptChecks: true,
      juniorHandlerFee: 15,
      acceptCash: false,
    },
    club: { name: 'Prairie Hills Kennel Club', logoUrl: null },
    secretary: {
      name: 'Morgan Example',
      email: 'secretary@example.com',
      phone: '555-0101',
      mailingAddress: '1 Sample Street, Springfield, KS 66000',
    },
    officials: {
      chairman: {
        name: 'Jordan Sample',
        email: 'chair@example.com',
        phone: '555-0102',
        mailingAddress: '2 Sample Avenue, Springfield, KS 66000',
      },
    },
    officers: [
      { position: 'president', name: 'Casey Placeholder' },
      { position: 'vice_president', name: 'Riley Placeholder' },
      { position: 'secretary', name: 'Avery Placeholder' },
      { position: 'treasurer', name: 'Quinn Placeholder' },
    ],
    committee: ['Morgan Example', 'Taylor Sample', 'Skyler Sample', 'Jordan Sample', 'Drew Sample'],
    trials: DAYS.map((day, d) => ({
      name: day.name,
      date: day.date,
      startTime: '8:00 AM',
      eventNumber: day.event,
      type: 'Scent Work',
      judges: [...JUDGES, GUEST_JUDGES[d]].map((name, j) => ({
        name,
        residence: [
          'Springfield, KS',
          'Fairview, KS',
          'Lakeside, KS',
          'Hillcrest, MO',
          'Riverton, KS',
        ][j],
        // Same labels as the trial's classes below (Novice is split into A and B).
        classes: LEVELS.flatMap(level =>
          ELEMENTS.filter((_, e) => (e + d + j) % 4 === 0).flatMap(el =>
            level === 'Novice' ? [`${el} Novice A`, `${el} Novice B`] : [`${el} ${level}`]
          )
        ).concat(j === 0 ? ['Detective'] : []),
      })),
      classes: [
        ...ELEMENTS.flatMap(element =>
          LEVELS.flatMap((level): PremiumClass[] =>
            level === 'Novice'
              ? [
                  { element, level, section: 'A' },
                  { element, level, section: 'B' },
                ]
              : [{ element, level, section: null }]
          )
        ),
        { element: '', level: '', section: null, name: 'Detective' },
        // No judge is assigned this one, so it can only print in the trial's own class list.
        { element: '', level: '', section: null, name: `${UNASSIGNED_CLASS_PREFIX} ${day.name}` },
      ],
    })),
    supplemental: {
      vetClinic: {
        name: 'Example Veterinary Care Center',
        address: '3 Sample Road, Springfield, KS 66000',
        phone: '555-0103',
      },
      accommodations: Array.from({ length: 10 }, (_, i) => ({
        name: `Example Inn Number ${i + 1}`,
        address: `${100 + i} Hotel Road, Springfield, KS 66000`,
        phone: `555-02${String(i).padStart(2, '0')}`,
      })),
      venueInfo: {
        emergencyLine: 'Example Emergency Line 555-0199',
        hospitals: [
          {
            name: 'Example Animal Hospital',
            address: '9 Sample Lane, Springfield, KS',
            phone: '555-0150',
          },
          {
            name: 'Example Overnight Pet ER',
            address: '11 Sample Lane, Springfield, KS',
            phone: '555-0151',
          },
        ],
        campgrounds: [
          {
            name: 'Example Creek Campground',
            address: '5 Camp Road, Springfield, KS',
            phone: '555-0160',
          },
        ],
        directions:
          'Take exit 12 from the interstate, go north two miles, and turn left at the Example Feed Store.',
      },
      coverImageUrl: null,
      hospitalityNotes:
        'Coffee and water are provided in the Main Hall each morning. A volunteer lunch is sold on site on Saturday and Sunday; please bring cash. Crating space is first come, first served, and handlers are asked to leave aisles clear. Vendors will be set up along the east wall from 8:00 am each day, and a sample table of club information sits beside the check-in desk.',
      awardsDescription: THREE_DAY_AWARDS,
      additionalNotes: THREE_DAY_ADDITIONAL_NOTES,
    },
    narratives: { showHours: THREE_DAY_SHOW_HOURS, trialInformation: THREE_DAY_TRIAL_INFORMATION },
  };
}
