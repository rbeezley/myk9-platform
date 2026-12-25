import ts from 'typescript';
import { splitTopLevel } from './postgrestEmbedGrants';

/**
 * Checks PostgREST `select` strings against the generated database types
 * (MYK9-3583). Pure functions only; the test file owns the repo scan.
 */

export interface Relationship {
  foreignKeyName: string;
  columns: string[];
  referencedRelation: string;
}

export interface Relation {
  columns: Set<string>;
  relationships: Relationship[];
}

export type Schema = Map<string, Relation>;

function member(type: ts.TypeNode | undefined, name: string): ts.TypeNode | undefined {
  if (!type || !ts.isTypeLiteralNode(type)) return undefined;
  const found = type.members.find(
    m => ts.isPropertySignature(m) && (m.name as ts.Identifier).text === name
  );
  return (found as ts.PropertySignature | undefined)?.type;
}

function propertyNames(type: ts.TypeNode | undefined): string[] {
  if (!type || !ts.isTypeLiteralNode(type)) return [];
  return type.members.filter(ts.isPropertySignature).map(m => (m.name as ts.Identifier).text);
}

function literal(type: ts.TypeNode | undefined): string {
  return type && ts.isLiteralTypeNode(type) && ts.isStringLiteral(type.literal)
    ? type.literal.text
    : '';
}

function relationshipsOf(type: ts.TypeNode | undefined): Relationship[] {
  if (!type || !ts.isTupleTypeNode(type)) return [];
  return type.elements.map(el => {
    const columns = member(el, 'columns');
    return {
      foreignKeyName: literal(member(el, 'foreignKeyName')),
      columns: columns && ts.isTupleTypeNode(columns) ? columns.elements.map(literal) : [],
      referencedRelation: literal(member(el, 'referencedRelation')),
    };
  });
}

/** Tables and views of `Database['public']`, read from the generated types source. */
export function parseSchema(source: string): Schema {
  const sf = ts.createSourceFile('database.types.ts', source, ts.ScriptTarget.Latest, true);
  const database = sf.statements.find(
    (s): s is ts.TypeAliasDeclaration =>
      ts.isTypeAliasDeclaration(s) && s.name.text === 'Database'
  );
  const publicSchema = member(database?.type, 'public');
  const schema: Schema = new Map();
  for (const group of ['Tables', 'Views']) {
    const relations = member(publicSchema, group);
    for (const name of propertyNames(relations)) {
      const relation = member(relations, name);
      schema.set(name, {
        columns: new Set([
          ...propertyNames(member(relation, 'Row')),
          ...propertyNames(member(relation, 'ComputedFields')),
        ]),
        relationships: relationshipsOf(member(relation, 'Relationships')),
      });
    }
  }
  return schema;
}

/** The relation an embed points at: a relation name, a FK constraint or a FK column. */
function embedTarget(schema: Schema, base: string, name: string): string | undefined {
  if (schema.has(name)) return name;
  const own = schema
    .get(base)
    ?.relationships.find(r => r.foreignKeyName === name || r.columns.includes(name));
  if (own) return own.referencedRelation;
  for (const [table, relation] of schema) {
    if (relation.relationships.some(r => r.foreignKeyName === name)) return table;
  }
  return undefined;
}

/**
 * What PostgREST would refuse in `select` read from `base`: columns that do not
 * exist, and embeds that name nothing. Empty when the select matches the schema.
 */
export function selectProblems(schema: Schema, base: string, select: string): string[] {
  const relation = schema.get(base);
  if (!relation) return [`unknown relation ${base}`];
  const problems: string[] = [];
  for (const raw of splitTopLevel(select)) {
    const item = raw.replace(/\s+/g, '').replace(/^\.\.\./, '');
    const open = item.indexOf('(');
    // `alias:rest` -> `rest`; `::` is a cast, not an alias.
    const unaliased = (open < 0 ? item : item.slice(0, open)).replace(/^[^:]+:(?!:)/, '');
    if (open >= 0 && !/(^|\.)(count|sum|avg|min|max)$/.test(unaliased)) {
      const name = unaliased.split('!')[0];
      const target = embedTarget(schema, base, name);
      if (target) problems.push(...selectProblems(schema, target, item.slice(open + 1, -1)));
      else problems.push(`${base} has no relation ${name}`);
      continue;
    }
    // Drop the cast, the JSON path and the aggregate suffix.
    const column = unaliased.split(/::|->|\./)[0];
    if (column === '' || column === '*' || /^(count|sum|avg|min|max)(\(|$)/.test(column)) continue;
    if (!relation.columns.has(column)) problems.push(`${base}.${column} does not exist`);
  }
  return problems;
}
