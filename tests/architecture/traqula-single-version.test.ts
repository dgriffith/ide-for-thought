/**
 * The SPARQL parser tree resolves to ONE version of each `@traqula/*` package,
 * and shacl-engine's Comunica engine is the app's Comunica version (#3096).
 *
 * Two Comunica engines run in main: `@comunica/query-sparql-rdfjs` (the graph
 * query path) and `@comunica/query-sparql-rdfjs-lite` (inside `shacl-engine`,
 * which runs every `sh:sparql` inspection constraint). Each pins a line of the
 * `@traqula/*` parser packages. Those packages share one `@traqula/core` by
 * identity — a parser whose grammar rules were built against another copy of
 * core rejects every query with "Redundant input, expecting EOF but found:
 * PREFIX". Under the hoisted linker that is exactly what happens the moment the
 * lockfile carries two traqula lines: the newer line is hoisted, and every
 * package of the older line gets its own nested copy of core.
 *
 * Dependabot's Comunica 5.5.1 bump did that: `shacl-engine` declares
 * `query-sparql-rdfjs-lite ^5.2.3`, so its engine stayed on 5.4.1 → traqula
 * 1.4.0 while the app moved to traqula 1.5.0, and every SHACL inspection with a
 * SPARQL constraint found nothing — `contradiction` among them — with the error
 * only in the log. `pnpm-workspace.yaml` ties the lite engine (and
 * `utils-bindings-factory`, which builds the `$this` binding it is handed) to
 * the app's own `@comunica/query-sparql-rdfjs` spec, so a bump moves them
 * together; this test is what fails when a new edge pulls the lines apart
 * again. It reads the lockfile, so it is offline and runs before any install.
 *
 * When it fires: `pnpm update '@traqula/*' --depth 100 --lockfile-only`
 * collapses the lines when every dependent's range allows it (it did in
 * #3096); if a dependent pins the old line, add an override for THAT edge in
 * `pnpm-workspace.yaml`, with a reason, as the Comunica ones there are.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseAllDocuments } from 'yaml';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

interface Lockfile {
  importers: Record<string, { dependencies?: Record<string, { version: string }> }>;
  packages: Record<string, unknown>;
}

// pnpm 12 writes the lockfile as two YAML documents (`---`): a small one for the
// package manager's own config dependencies, then the project's. Both carry
// `importers` / `packages` / `snapshots`, so merge each section rather than
// letting the second document replace the first's.
function readLockfile(): Lockfile {
  const docs = parseAllDocuments(fs.readFileSync(path.join(ROOT, 'pnpm-lock.yaml'), 'utf-8')).map(
    (d) => d.toJS() as Record<string, Record<string, unknown>>,
  );
  const merged: Record<string, Record<string, unknown>> = {};
  for (const doc of docs) {
    for (const [section, value] of Object.entries(doc)) {
      merged[section] = typeof value === 'object' && value !== null ? { ...merged[section], ...value } : value;
    }
  }
  return merged as unknown as Lockfile;
}
const lock = readLockfile();

/** `'@scope/name@1.2.3'` / `'name@1.2.3(peer@x)'` → `[name, version]`. */
function nameAndVersion(key: string): [string, string] {
  const at = key.lastIndexOf('@');
  return [key.slice(0, at), key.slice(at + 1).replace(/\(.*$/, '')];
}

describe('one @traqula line, and one Comunica for both engines (#3096)', () => {
  it('every @traqula/* package resolves to a single version in pnpm-lock.yaml', () => {
    const versions = new Map<string, Set<string>>();
    for (const key of Object.keys(lock.packages)) {
      if (!key.startsWith('@traqula/')) continue;
      const [name, version] = nameAndVersion(key);
      (versions.get(name) ?? versions.set(name, new Set()).get(name)!).add(version);
    }
    expect(versions.size, 'no @traqula/* packages in the lockfile — did Comunica stop using traqula?').toBeGreaterThan(0);

    const split = [...versions].filter(([, v]) => v.size > 1).map(([n, v]) => `${n}: ${[...v].sort().join(', ')}`);
    expect(
      split,
      `@traqula/* resolves to more than one version — the hoisted linker will nest a second @traqula/core and ` +
        `the older parser will reject every query. Collapse the lines (see this file's header):\n  ${split.join('\n  ')}`,
    ).toEqual([]);
  });

  it("shacl-engine's query-sparql-rdfjs-lite is the same version as the app's query-sparql-rdfjs", () => {
    const app = lock.importers['.']?.dependencies?.['@comunica/query-sparql-rdfjs']?.version.replace(/\(.*$/, '');
    expect(app, 'the app no longer depends on @comunica/query-sparql-rdfjs directly').toBeTruthy();

    const resolved = (pkg: string) =>
      Object.keys(lock.packages)
        .filter((k) => nameAndVersion(k)[0] === pkg)
        .map((k) => nameAndVersion(k)[1]);
    for (const pkg of ['@comunica/query-sparql-rdfjs-lite', '@comunica/utils-bindings-factory']) {
      expect(
        resolved(pkg),
        `${pkg} is not on the app's Comunica (${app}) — the pnpm-workspace.yaml override tying it to ` +
          `@comunica/query-sparql-rdfjs is gone or no longer applies`,
      ).toEqual([app]);
    }
  });
});
