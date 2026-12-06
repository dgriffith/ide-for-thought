/**
 * A folder's view source (#3109): an inline SPARQL query view over the notes
 * under the folder, with the folder's path escaped as a literal.
 */
import { describe, it, expect } from 'vitest';
import { folderViewSource, sparqlStringLiteral } from '../../../src/shared/views/folder-view';
import { viewKeyFor, queryViewTitle } from '../../../src/shared/views/view-source-spec';

describe('folderViewSource (#3109)', () => {
  it('scopes to the folder\'s path prefix, names the note column, and is titled by the folder', () => {
    const src = folderViewSource('trip/prague');
    expect(src).toMatchObject({ kind: 'query', language: 'sparql', note: 'note', title: 'trip/prague' });
    if (src.kind !== 'query') throw new Error('expected an inline query');
    expect(src.query).toContain('?note a minerva:Note');
    expect(src.query).toContain('minerva:relativePath ?path');
    expect(src.query).toContain('FILTER(STRSTARTS(STR(?path), "trip/prague/"))');
  });

  it('the root has no path filter, and takes the thoughtbase\'s name as its title', () => {
    const root = folderViewSource('', 'My Thoughtbase');
    if (root.kind !== 'query') throw new Error('expected an inline query');
    expect(root.query).not.toContain('FILTER');
    expect(queryViewTitle(root)).toBe('My Thoughtbase');
    expect(queryViewTitle(folderViewSource(''))).toBe('All notes');
  });

  it('a folder named with quotes or backslashes is still one literal', () => {
    expect(sparqlStringLiteral('say "hi"\\there')).toBe('"say \\"hi\\"\\\\there"');
    const src = folderViewSource('odd "name"/');
    if (src.kind !== 'query') throw new Error('expected an inline query');
    expect(src.query).toContain('STRSTARTS(STR(?path), "odd \\"name\\"/")');
    expect(src.title).toBe('odd "name"');
  });

  it('the same folder keys the same view, so its tab and state are found again', () => {
    expect(viewKeyFor(folderViewSource('a/b'))).toBe(viewKeyFor(folderViewSource('a/b')));
    expect(viewKeyFor(folderViewSource('a/b'))).not.toBe(viewKeyFor(folderViewSource('a')));
  });
});
