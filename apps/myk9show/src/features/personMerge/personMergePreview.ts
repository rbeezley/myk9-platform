/**
 * The shape `person_merge_preview` returns (MYK9-2884), read defensively: the RPC returns
 * jsonb, so every field is checked here once and the sheet never touches raw JSON.
 */

export interface MergePreviewPerson {
  id: string;
  name: string;
  email: string | null;
  hasSignIn: boolean;
}

export interface MergePreviewMove {
  table: string;
  column: string;
  refersTo: 'person' | 'sign_in' | 'exhibitor_profile';
  rule: 'moves' | 'dedupes';
  rows: number;
  collisions: number;
}

export interface MergePreviewRole {
  role: string;
  club: string | null;
  show: string | null;
  active: boolean;
  keptAlreadyHas: boolean;
  /** The kept record's grant is off now and the merge turns it back on. */
  turnsOn: boolean;
}

export interface MergePreviewNote {
  code: string;
  message: string;
  fix?: string;
}

export interface MergePreview {
  kept: MergePreviewPerson | null;
  merged: MergePreviewPerson | null;
  keptSignInEmail: string | null;
  otherSignInEmail: string | null;
  suggestedKeptId: string | null;
  moves: MergePreviewMove[];
  roles: MergePreviewRole[];
  fills: { field: string; value: string }[];
  warnings: MergePreviewNote[];
  blocks: MergePreviewNote[];
}

type Raw = Record<string, unknown>;

const isObject = (value: unknown): value is Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const str = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const num = (value: unknown): number => (typeof value === 'number' ? value : Number(value) || 0);
const list = (value: unknown): Raw[] => (Array.isArray(value) ? value.filter(isObject) : []);

function person(value: unknown): MergePreviewPerson | null {
  if (!isObject(value) || !str(value.id)) return null;
  return {
    id: str(value.id) as string,
    name: str(value.name) ?? '',
    email: str(value.email),
    hasSignIn: value.has_sign_in === true,
  };
}

function note(value: Raw): MergePreviewNote {
  const fix = str(value.fix);
  return {
    code: str(value.code) ?? '',
    message: str(value.message) ?? '',
    ...(fix ? { fix } : {}),
  };
}

export function parseMergePreview(data: unknown): MergePreview {
  const doc = isObject(data) ? data : {};
  return {
    kept: person(doc.kept),
    merged: person(doc.merged),
    keptSignInEmail: str(doc.kept_sign_in_email),
    otherSignInEmail: str(doc.other_sign_in_email),
    suggestedKeptId: str(doc.suggested_kept_id),
    moves: list(doc.moves).map(m => ({
      table: str(m.table) ?? '',
      column: str(m.column) ?? '',
      refersTo: (str(m.refers_to) ?? 'person') as MergePreviewMove['refersTo'],
      rule: str(m.rule) === 'dedupes' ? 'dedupes' : 'moves',
      rows: num(m.rows),
      collisions: num(m.collisions),
    })),
    roles: list(doc.roles).map(r => ({
      role: str(r.role) ?? '',
      club: str(r.club),
      show: str(r.show),
      active: r.active === true,
      keptAlreadyHas: r.kept_already_has === true,
      turnsOn: r.turns_on === true,
    })),
    fills: list(doc.fills).map(f => ({ field: str(f.field) ?? '', value: str(f.value) ?? '' })),
    warnings: list(doc.warnings).map(note),
    // A preview the client cannot read is never a clean one.
    blocks: isObject(data)
      ? list(doc.blocks).map(note)
      : [{ code: 'unreadable', message: "Couldn't read the merge preview." }],
  };
}
