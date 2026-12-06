/**
 * A view over a folder's notes, typed or not (#3109): what the Notes
 * sidebar's "View Folder as ▸" opens. The 4.0 layouts ran over a type's
 * instances or a query's rows, so a folder of untyped notes had no sidebar
 * gesture at all — "View Objects ▸" lists only the object types under it.
 *
 * Nothing new is drawn: a folder view is an ordinary inline query view
 * (`view-source-spec.ts`, #2945) over the notes whose path is under the
 * folder, so it keys, saves (Save as note) and navigates like any other.
 * Its one column names the note, so the layouts it offers are the ones whose
 * rules hold with no properties — list, table, gallery (`layoutsFor`). The
 * graph of a folder is the whole-thoughtbase graph's folder filter (#2958),
 * which already carries the full edge model, not a view layout.
 */
import type { QuerySourceSpec } from './view-source-spec';

/** `s` as a SPARQL string literal, its backslashes, quotes and line breaks escaped. */
export function sparqlStringLiteral(s: string): string {
  return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r')}"`;
}

/**
 * The query view over the notes under `folder` ('' for the whole thoughtbase),
 * titled by `label` (default: the folder's path, or "All notes" for the root).
 * `minerva:` is one of the prefixes every query gets injected.
 */
export function folderViewSource(folder: string, label?: string): QuerySourceSpec {
  const dir = folder.replace(/^\/+|\/+$/g, '');
  const scope = dir === '' ? '' : `\n  FILTER(STRSTARTS(STR(?path), ${sparqlStringLiteral(`${dir}/`)}))`;
  const query = `SELECT ?note WHERE {\n  ?note a minerva:Note ;\n        minerva:relativePath ?path .${scope}\n}`;
  return { kind: 'query', language: 'sparql', query, note: 'note', title: label ?? (dir === '' ? 'All notes' : dir) };
}
