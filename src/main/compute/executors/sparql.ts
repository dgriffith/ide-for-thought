/**
 * SPARQL fence executor (#239) — first concrete language on top of the
 * compute shell (#238). Dispatches through the same `queryGraph` path
 * the Query Panel already uses, so a fence in a note and a query tab
 * with identical SPARQL produce identical rows.
 */

import { queryGraph } from '../../graph';
import { projectContext } from '../../project-context-types';
import type { ExecutorFn } from '../registry';

/**
 * Run a SPARQL SELECT against the project's graph. Returns a
 * `type: "table"` output on success, or a structured error on syntax /
 * runtime failure. Bindings come back as `Record<variable, value>`
 * objects from the graph layer — we flatten them into row-major order.
 *
 * The column list is the query's SELECT projection, which `queryGraph`
 * reads from Comunica's result metadata. It used to be the keys of the
 * bindings themselves, which happened to come back in projection order
 * until Comunica 5.5 started handing them back in join order (#3096), so
 * `SELECT ?title ?path` could render as `path | title` depending on how
 * the engine planned the query.
 */
export const executeSparql: ExecutorFn = async (code, ctx) => {
  const response = await queryGraph(projectContext(ctx.rootPath), code);
  // `queryGraph` returns `{ ok: false, error }` on parse / runtime
  // failure — surface that as a cell-level error rather than a thrown
  // exception, so the shell writes a readable output block.
  if (!response.ok) return { ok: false, error: response.error };

  const rows = response.results as Array<Record<string, string>>;
  if (rows.length === 0) {
    return { ok: true, output: { type: 'table', columns: [], rows: [] } };
  }
  // Projection order, when the engine reported it. Otherwise union the keys
  // across all bindings — some engines produce row-shape variance when
  // OPTIONAL clauses leave variables unbound in some rows, and the first
  // row's keys alone would drop those columns.
  let columns = response.columns;
  if (columns.length === 0) {
    const columnSet = new Set<string>();
    for (const r of rows) {
      for (const k of Object.keys(r)) columnSet.add(k);
    }
    columns = [...columnSet];
  }
  // A solution binding with no variables (ASK-like edge case or a bare
  // `SELECT *` against zero triples) comes through as `[{}]` — an empty
  // columns list with a one-row carrier. Render it as empty.
  if (columns.length === 0) {
    return { ok: true, output: { type: 'table', columns: [], rows: [] } };
  }
  const tableRows = rows.map((r) => columns.map((c) => r[c] ?? ''));
  return { ok: true, output: { type: 'table', columns, rows: tableRows } };
};
