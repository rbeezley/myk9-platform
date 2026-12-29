import { isQualifiedForOrganization, judgeDisplayName } from './qualifiedJudges';

/** A judge as a searchable list shows them: name, judge number and what they judge. */
export interface ListedJudge {
  id: string;
  name: string;
  numbers: string[];
  credential: string;
  disciplines: string;
}

/** A live judge record, or the device copy of one, which holds no numbers. */
interface ListableJudge {
  id: string;
  firstName?: string | null | undefined;
  lastName?: string | null | undefined;
  judgeQualifications?:
    | ReadonlyArray<{
        status?: string | null | undefined;
        organization?: string | null | undefined;
        judgeNumber?: string | null | undefined;
        showTypes?: readonly string[] | null | undefined;
      }>
    | null
    | undefined;
}

/** Judges qualified for the organization, each number named once however many records hold it. */
export function toListedJudges(
  judges: ReadonlyArray<ListableJudge>,
  organization: string | null | undefined
): ListedJudge[] {
  if (!organization) return [];
  return judges
    .filter(judge => isQualifiedForOrganization(judge, organization))
    .map(judge => {
      const own = (judge.judgeQualifications || []).filter(
        q => q.organization === organization && q.status === 'Active'
      );
      return {
        id: judge.id,
        name: judgeDisplayName(judge),
        numbers: [...new Set(own.flatMap(q => (q.judgeNumber ? [q.judgeNumber] : [])))],
        credential: [
          ...new Set(
            own.map(q => (q.judgeNumber ? `${organization} #${q.judgeNumber}` : organization))
          ),
        ].join('; '),
        disciplines: [...new Set(own.flatMap(q => q.showTypes ?? []))].join(', '),
      };
    });
}
