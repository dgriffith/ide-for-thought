import { defineConfig } from 'vitest/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { svelteTesting } from '@testing-library/svelte/vite';
import { skipReporter } from './scripts/vitest-skip-reporter.mjs';

export default defineConfig({
  // Svelte + testing-library plugins let vitest transform `.svelte`
  // imports — needed for renderer component tests (#396 / OcrProgressDialog
  // onwards). `svelteTesting` adds the browser resolve condition and
  // wires the auto-cleanup hook between tests.
  //
  // (The no-op `style` preprocessor that used to live here worked around a
  // vitest-2 + vite-6 crash in vite's `PartialEnvironment` constructor; it's
  // no longer needed under vite 7 + vitest 4 and was removed.)
  plugins: [
    svelte({
      hot: false,
    }),
    svelteTesting(),
  ],
  test: {
    include: ['tests/**/*.test.ts'],
    // Registrar tests drive raw IPC handlers with hand-built events; the
    // sender guard is tested on its own (#2553). See the file's header.
    // …and safeFetch resolves names without real DNS (#2566).
    setupFiles: ['tests/setup/trust-ipc-senders.ts', 'tests/setup/hermetic-dns.ts'],
    // `default` is the familiar concise summary; `skipReporter` (#2061) adds
    // the one thing it's missing — naming any skipped test, so "1 skipped"
    // never requires a `--reporter=verbose` re-run to identify.
    reporters: ['default', skipReporter],
    // Unified timeout for both `pnpm test` and `pnpm coverage`. Some tests
    // (e.g., watcher, chokidar waits, network probes) need >5s to avoid flakes;
    // 30s provides enough headroom without being overly lenient (#1942).
    testTimeout: 30000,
    // Turn off Node's built-in Web Storage in the test workers (#2390).
    //
    // Node 25 unflagged `globalThis.localStorage`; with no `--localstorage-file`
    // the getter prints "`--localstorage-file` was provided without a valid
    // path" on first touch. Renderer modules that probe `localStorage` at import
    // time (`refactor/settings.ts`'s `typeof localStorage` guard) do exactly that
    // when a NODE-environment test imports them, so a run printed the warning
    // once per worker that happened to. jsdom tests are unaffected either way —
    // the jsdom environment installs its own `localStorage`.
    //
    // Disabling it, rather than pointing it at a file, is the fix: a real file
    // would be storage shared across every worker and run, and it makes a
    // node-environment test see what `.nvmrc`'s Node 24 (CI) sees —
    // `localStorage` undefined — instead of whichever Node the laptop has. The
    // flag is accepted by both lines (24: `--experimental-webstorage` is off by
    // default; 25+: on, and this negation is the documented opt-out).
    execArgv: ['--no-experimental-webstorage'],
    // ── Execution strategy: the defaults, deliberately (#2248) ─────────────
    //
    // Nothing here sets `pool`, `poolOptions`, `maxWorkers`, `isolate` or
    // `fileParallelism`. Vitest 5 therefore runs `forks` with `isolate: true`
    // — the safest and slowest combination — and that is the right default for
    // this suite: it is genuinely filesystem-stateful (chokidar watchers,
    // DuckDB handles, real temp projects per test). `isolate: false` would be
    // reckless here, and vitest's own hint puts it at ~14s of a ~9-minute run
    // anyway.
    //
    // UPDATE (#2359): PRs ran plain `pnpm test` and `pnpm coverage` gated
    // pushes to main only — the "trim what the step does" option named below,
    // taken when the step reached 686s on 2026-09-27.
    //
    // UPDATE 2 (after #2432): reversed. A post-merge floor verdict let #2432
    // merge green and leave main red for three commits, which blocks releases
    // (#2371). `pnpm coverage` is now ci.yml's own `coverage` job, required on
    // PRs and on main and running in PARALLEL with lint-and-test — the repo is
    // public, so the extra runner is free and the critical path is
    // max(lint-and-test, coverage) rather than their sum. That puts this
    // step's duration back on the PR critical path by itself, so the revisit
    // trigger below applies to the `coverage` job's "Test + coverage" step.
    // The history is kept for the next revisit.
    //
    // `pnpm coverage` was the PR critical path. Measured on CI run 35775982191
    // (2026-09-22): `lint-and-test` 801s total, of which "Test + coverage" is
    // 568s — 71%. `ci.yml`'s three jobs have no `needs:` edges and run in
    // parallel (audit 13s, e2e 239s), so PR latency IS this job. Two days
    // earlier the same step was 483s of 725s (67%), so the share is growing,
    // not stable. Re-measure with:
    //
    //   gh api repos/:owner/:repo/actions/runs/<id>/jobs \
    //     --jq '.jobs[] | select(.name=="lint-and-test") | .steps[]
    //           | "\(.name) \((.completed_at|fromdateiso8601)
    //                          - (.started_at|fromdateiso8601))s"'
    //
    // ── Why sharding is not the answer yet ─────────────────────────────────
    //
    // `vitest --shard=i/n` across parallel jobs would roughly halve the
    // critical path, and the obvious wiring — `--reporter=blob` per shard,
    // then `--mergeReports` — does exist in vitest 5. It does not do what is
    // needed here, and this was checked rather than assumed (#2248):
    //
    //   - Run per-shard with the config as-is and EVERY shard fails, because
    //     the per-file/per-glob `coverage.thresholds` map below is evaluated
    //     independently by each shard against only its own slice. Every file a
    //     shard didn't touch reports 0%.
    //   - `--mergeReports` merges test RESULTS but carries NO coverage.
    //     Measured: merging two shards' blobs reported both files passed and a
    //     coverage summary of 862 files, 0 covered, 0%.
    //
    // So sharding means: run shards with thresholds off, emit raw coverage
    // JSON from each, merge it outside vitest (nyc/istanbul-lib-coverage), and
    // re-implement the threshold map below against the combined report. That
    // map is ~490 lines of per-area floors with written justifications and is
    // one of this codebase's real strengths; reimplementing its enforcement
    // outside vitest to save CI minutes is a bad trade today.
    //
    // ── When to revisit ────────────────────────────────────────────────────
    //
    // When the "Test + coverage" step crosses ~12 min, or PR latency becomes a
    // throughput constraint (more contributors, a merge queue). At 568s we are
    // at ~79% of that trigger. The cheaper thing to try first is trimming what
    // the step does, not how it is scheduled — `pnpm test` without coverage is
    // a fraction of it, so running coverage only on main (and plain tests on
    // PRs) would buy most of the latency back without touching the thresholds.

    // Pin the ambient zone for the whole suite (#1943) — without this, any
    // local-time assertion that doesn't explicitly pin its own clock/TZ
    // inherits whatever zone the runner happens to be in, so the same test
    // passes on a US laptop and fails in UTC CI (or vice versa). Phoenix
    // never observes DST, so this is a fixed, year-round offset rather than
    // a zone whose UTC delta shifts depending on which day the suite runs.
    // Individual tests that specifically need to probe a *different* zone
    // (e.g. a UTC-vs-local-date bug) still set and restore `process.env.TZ`
    // themselves — see `refactor/extract.test.ts`.
    env: {
      TZ: 'America/Phoenix',
    },
    coverage: {
      // v8 is the only provider we need; istanbul is slower and adds a
      // dep we don't have. text-summary lands in stdout for the baseline
      // report; html is the human-readable view; lcov-only feeds future
      // CI integrations (Codecov, etc.) without bloating reports/ now.
      provider: 'v8',
      reporter: ['text', 'text-summary', 'html', 'lcov'],
      include: ['src/**/*.{ts,svelte}'],
      exclude: [
        '**/*.d.ts',
        '**/*.test.ts',
        // Generated UI shells / electron-forge output / vite dust.
        '.vite/**',
        'dist/**',
        'out/**',
        // The fixture project is hand-authored markdown + ttl, no app code.
        'tests/fixtures/**',
        // Hand-bundled CSL XML/JSON aren't source we author.
        'src/main/publish/csl/bundled/**',
        // Ontology turtle blobs aren't code.
        '**/*.ttl',
      ],
      // Floors per area (#679). Set below the current numbers with headroom
      // so a small refactor won't flap CI, but a real regression on the trust
      // (llm) and security (notebase) paths fails. CI runs `pnpm coverage`, so
      // these gate on every PR.
      //
      // This block deliberately carries NO summary numbers (#2267). It used to
      // ("shared ~? , llm ~74% lines / 51% branch") — a placeholder that
      // shipped unfilled, beside figures the per-glob entries twenty lines down
      // had long since contradicted. Every measurement lives on the entry it
      // describes, where the person changing that floor is already reading.
      thresholds: {
        // Global backstop (#1598): a coarse aggregate net over the whole
        // `include` set, so a wholesale coverage regression fails CI even in
        // trees without their own tuned floor below. Deliberately modest — the
        // per-glob floors are the real per-area gates; this only trips on a
        // broad drop. Measured aggregate at floor-time: ~65% S / 58% B / 58% F /
        // 67% L, so these sit well below and won't flap on a small change.
        statements: 45,
        branches: 40,
        functions: 40,
        lines: 45,
        // Ratcheted 2026-08-26 (#1932): measured 95.9% L / 86.1% B, set to 91% / 82%.
        // Added missing branch floor; lines tightened from 70 (3-5 pt margin).
        'src/shared/**': {
          lines: 91,
          functions: 70,
          statements: 70,
          branches: 82,
        },
        // Trust path — proposals, approval gate, tool dispatch, turtle. Branch
        // floor tightened 38 → 45 once the expiry/auto-reject + malformed-bundle
        // branches got tests (#1000); measured ~51% branch now.
        // Ratcheted 2026-08-26 (#1932): measured 85.1% L / 70.5% B, set to 81% / 66%
        // (3-5 points below to avoid flap on small refactors but fail on real regressions).
        'src/main/llm/**': {
          lines: 81,
          functions: 58,
          statements: 55,
          branches: 66,
        },
        // The `tools/` subtree (the LLM tool-call surface itself) sat far
        // below the `llm/**` aggregate above: 7 of its ~25 modules were
        // effectively untested (#1935), including `set_properties` — an
        // LLM-originated graph write whose write-guard fatality only holds
        // on paths a test actually exercises. (`set_properties` here is the
        // tool that emits the draft; the apply path it drafts for is
        // `src/main/llm/set-properties.ts`, covered separately by
        // `set-properties-apply.test.ts`.) Now covered by
        // `set-properties-tool.test.ts`, `propose-compute-tool.test.ts`,
        // `ask-user-tool.test.ts`, `query-graph-tool.test.ts`,
        // `search-notes-tool.test.ts`, `fetch-properties-tool.test.ts`, and
        // `describe-graph-schema-tool.test.ts`. Measured: 95.7% L / 100% F /
        // 92.5% S / 84.2% B; floors ~8-10pts below so a refactor won't flap
        // but a new untested tool fails.
        'src/main/llm/tools/**': {
          lines: 88,
          functions: 90,
          statements: 84,
          branches: 74,
        },
        // Security path — fs sandbox, write pipeline, rename/merge link rewrites.
        'src/main/notebase/**': {
          lines: 80,
          functions: 78,
          statements: 78,
          branches: 65,
        },
        // Feature trees — well-tested today but previously unfenced (#999).
        // Floors set ~10 points below the measured-at-floor-time numbers (in
        // parens) so a small refactor won't flap, but new untested code fails.
        // publish ~93% L / 92% F / 89% S / 75% B.
        'src/main/publish/**': {
          lines: 82,
          functions: 82,
          statements: 80,
          branches: 65,
        },
        // views (#2944) ~100% L / 100% F / 98% S / 78% B — one module, the query
        // view's rows; single-file, so 8-15 points under (one new file swings it).
        'src/main/views/**': {
          lines: 85,
          functions: 85,
          statements: 85,
          branches: 70,
        },
        // sources ~89% L / 91% F / 87% S / 75% B.
        'src/main/sources/**': {
          lines: 80,
          functions: 80,
          statements: 78,
          branches: 65,
        },
        // The DuckDB file-access lockdown (#2437) is its own trust boundary —
        // it is what keeps `query_sql` inside the thoughtbase — so the
        // `sources/**` aggregate must not be able to carry it. 100% at
        // floor-time via `tables-lockdown.test.ts`.
        'src/main/sources/duckdb-lockdown.ts': {
          lines: 95,
          functions: 95,
          statements: 95,
          branches: 90,
        },
        // The relation allowlist on `query_sql` (#2442) — what keeps the model
        // out of `.minerva/`, which the root lockdown above cannot exclude.
        // Same reasoning: its own floor. 100% L/F/S, 94% B at floor-time via
        // `llm-sql-guard.test.ts`.
        'src/main/sources/llm-sql-guard.ts': {
          lines: 95,
          functions: 95,
          statements: 95,
          branches: 88,
        },
        // Local note history (#1158) — capture, retention, labels, the limits.
        // Measured at floor-time: 92% L / 100% F / 91% S / 88% B; floors ~10
        // points below so a refactor won't flap but new untested code fails.
        'src/main/history/**': {
          lines: 82,
          functions: 88,
          statements: 80,
          branches: 75,
        },
        // graph ~90% L / 90% F / 86% S / 73% B.
        'src/main/graph/**': {
          lines: 80,
          functions: 80,
          statements: 78,
          branches: 62,
        },
        // compute ~86% L / 83% F / 83% S / 70% B.
        'src/main/compute/**': {
          lines: 75,
          functions: 74,
          statements: 74,
          branches: 60,
        },
        // Embeddings — the local semantic-search subsystem, previously
        // unfenced (#1925: `haveModel`-gated real-embedder tests skipped
        // silently in CI because nothing fetched the model before `pnpm
        // test`/`coverage`; this layer's own lack of a floor was part of why
        // that regression went unnoticed — it fell under the 45% global
        // backstop instead of a gate tuned to it). Measured with the model
        // staged (`pnpm fetch:model`, now wired as pretest/precoverage): 90%
        // L / 87% F / 86% S / 73% B; floors ~10pts below. `embed-worker.ts`
        // (0%, the worker-thread entry point) drags the aggregate down —
        // deliberately not excluded, since covering it is real future work,
        // not noise to filter out.
        'src/main/embeddings/**': {
          lines: 80,
          functions: 77,
          statements: 76,
          branches: 63,
        },
        // git publish — the isomorphic-git push engine + gh/HTTPS-token auth
        // (#254). Was 0% at the stale baseline; live is well-covered by the
        // publish-git / auth / push suites. Measured ~74% L / 74% F / 73% S /
        // 78% B; floors ~10pts below so a refactor won't flap but new untested
        // code fails. Remaining gaps in publish-git.ts are the real-remote push
        // paths, best left to integration rather than unit tests (#1614).
        // Ratcheted 2026-08-26 (#1932): measured 90.8% L, set to 86% (3-5 pt margin).
        'src/main/git/**': {
          lines: 86,
          functions: 62,
          statements: 62,
          branches: 66,
        },
        // IPC registrars — channel→module glue that was entirely unfenced
        // (QA C1 / #1612), then covered registrar by registrar until #1840
        // finished the job: every registrar now has a direct handler test, and
        // `tests/architecture/ipc-registrar-coverage.test.ts` keeps it that way
        // (a new registrar without one fails — that test, not a count written
        // here, is what knows how many there are). That took the layer from
        // ~33 L / 18.7 F / 30.7 S / 14.3 B to ~75.8 L / 76.5 F / 74.7 S / 61.7 B.
        //
        // The branch floor is the one that earns its keep: this layer owns the
        // `withRootPath` vs `withRootPathOr` decision, so a #1631 no-project
        // conflation now regresses into a test failure instead of passing in
        // silence. Floors sit ~10 points below measured so a refactor won't
        // flap. No longer a backstop — a real gate.
        'src/main/ipc/**': {
          lines: 65,
          functions: 66,
          statements: 64,
          branches: 51,
        },
        // ── Previously un-floored main subsystems (#2239, epic #2241) ─────
        // CLAUDE.md's LLM/Graph checklist asks "is its module covered by a
        // vitest.config.mts threshold?", and for fifteen main subsystems the
        // answer was no: they sat under the 45%-lines global backstop alone,
        // which is a net against a wholesale collapse, not a per-area gate.
        // All of them are well tested TODAY — every floor below was measured,
        // not aspired to. The gap this closes is the RATCHET, not the tests:
        // nothing stopped those ratios decaying one PR at a time.
        //
        // Floors sit 3-5 points below measured for the larger, stable trees
        // (the #1932 convention) and 8-10 below for the single-file ones,
        // where one new file moves the whole aggregate.

        // `mcp-client` is the sharpest case and the reason this item was
        // filed: a hand-rolled MCP protocol implementation — stdio + two HTTP
        // transports + SSE parsing + a full OAuth 2.1 flow with dynamic client
        // registration, a token store and a local callback server — with no
        // `@modelcontextprotocol/sdk` dependency behind it. 2,977 lines of
        // source against 4,494 of tests, and the one subsystem here where a
        // coverage regression has security consequences.
        // Measured: 99.9% L / 98.9% F / 98.3% S / 90.9% B.
        'src/main/mcp-client/**': {
          lines: 95,
          functions: 94,
          statements: 94,
          branches: 86,
        },
        // The OAuth half gets its own floor for the reason `ipc/helpers.ts`
        // and `register-proposals.ts` have theirs: an aggregate cannot fail on
        // account of one file, so a new token-exchange or issuer-validation
        // module landing at 0% would be carried by the 24 around it — on the
        // code path that decides who we hand a bearer token to.
        // Measured: 99.7% L / 98.7% F / 99.7% S / 95.7% B.
        'src/main/mcp-client/oauth/**': {
          lines: 95,
          functions: 94,
          statements: 95,
          branches: 90,
        },
        // skills ~88.5 L / 80 F / 87 S / 87.2 B. The markdown → ThinkingToolDef
        // pipeline (parse → loader → compile → register) plus the non-executing
        // template language; `stock/*.md` are prompt bodies, not code, and
        // aren't in the `include` set.
        // plugins ~94.0 L / 94.1 F / 92.3 S / 82.1 B. The plugin package format
        // (#2632): manifest validation and the containment checks on every
        // contributed path. Two files, so ~8 points of headroom.
        'src/main/plugins/**': {
          lines: 86,
          functions: 86,
          statements: 84,
          branches: 74,
        },
        'src/main/skills/**': {
          lines: 83,
          functions: 74,
          statements: 81,
          branches: 81,
        },
        // types ~92.7 L / 96.8 F / 90.9 S / 84.9 B. The object-type catalog and
        // its ontology compiler — `externalClass` alignment lives here (#2036).
        'src/main/types/**': {
          lines: 87,
          functions: 90,
          statements: 85,
          branches: 79,
        },
        // tags ~98.3 L / 100 F / 95.7 S / 62.5 B (#2430). Tag merge/rename: a
        // bulk rewrite of notes + source meta.ttl. Single file, so floors sit
        // ~10 below; the branch gap is the per-source failure arm.
        'src/main/tags/**': {
          lines: 88,
          functions: 90,
          statements: 85,
          branches: 52,
        },
        // clipper ~92.9 L / 94.6 F / 93 S / 83.7 B. A localhost HTTP server
        // taking browser-extension POSTs, with a shared secret — a remote-input
        // trust boundary, so the branch floor is the one that matters.
        'src/main/clipper/**': {
          lines: 87,
          functions: 88,
          statements: 87,
          branches: 78,
        },
        // search ~94.8 L / 100 F / 90.8 S / 82.8 B (minisearch provider + index).
        'src/main/search/**': {
          lines: 89,
          functions: 92,
          statements: 85,
          branches: 77,
        },
        // plugin-check ~94.8 L / 81.6 F / 86.5 S / 63.9 B: `minerva plugin
        // check` (#2654). Most uncovered branches are the "couldn't read it"
        // arms of the residue scan. Two files, so ~8 points of headroom.
        'src/main/plugin-check/**': {
          lines: 86,
          functions: 72,
          statements: 78,
          branches: 55,
        },
        // extensions ~99.1 L / 100 F / 98.5 S / 90.2 B (#2652): checking a
        // drafted skill or plugin, and saving it once the user says so. Two
        // files, so ~8 points of headroom.
        'src/main/extensions/**': {
          lines: 91,
          functions: 92,
          statements: 90,
          branches: 82,
        },
        // mcp-servers ~98 L / 94.6 F / 96.6 S / 90.2 B (the registry + config
        // store behind the MCP client above).
        'src/main/mcp-servers/**': {
          lines: 92,
          functions: 88,
          statements: 91,
          branches: 84,
        },
        // The "Don't ask again" store behind the mcp_call confirmation gate
        // (#2439) — its own trust boundary, so the glob above can't carry a
        // regression here. Measured 100 L / 100 F / 100 S / 93.75 B.
        'src/main/mcp-servers/tool-permissions.ts': {
          lines: 95,
          functions: 95,
          statements: 95,
          branches: 85,
        },
        // substrate ~82.5 L / 88.9 F / 81.4 S / 60.8 B — the electron-free
        // CLI/MCP server surface (epic #1145). Lowest branch number of the
        // group, so the floor sits lower rather than being quietly rounded up.
        'src/main/substrate/**': {
          lines: 77,
          functions: 82,
          statements: 76,
          branches: 55,
        },
        // config ~90.6 L / 100 F / 91.7 S / 86.1 B — `loadConfigFile` and the
        // shared `as*` decoders every migrated config reads through (#1640),
        // plus `json-file.ts` (#2283): the other read policy, which defaults on
        // ENOENT but rethrows corruption. The two sit together deliberately.
        // Re-measured with the strict loaders + file lock (#2416): ~95.4 L /
        // 98 F / 95.9 S / 90.7 B.
        'src/main/config/**': {
          lines: 85,
          functions: 92,
          statements: 86,
          branches: 80,
        },
        // file-lock.ts 100/100/100/100 (#2416). Its own floor because the glob
        // above would carry it at 0%: it is what keeps overlapping
        // read-modify-writes (mcp-servers, collections, OAuth tokens,
        // conversation transcripts) from losing an update, and nothing else
        // fails if it silently stops serializing.
        'src/main/config/file-lock.ts': {
          lines: 90,
          functions: 90,
          statements: 90,
          branches: 90,
        },
        // bibliography ~87.5 L / 90.9 F / 85.9 S / 65.6 B.
        'src/main/bibliography/**': {
          lines: 82,
          functions: 85,
          statements: 80,
          branches: 60,
        },
        // ── Single-file subsystems ────────────────────────────────────────
        // Each of these is one module in a directory of its own, so the glob
        // is a per-file floor in practice and one new file swings the whole
        // number — hence the wider 8-10 point margins.
        //
        // help-docs ~100 L / 100 F / 97 S / 80 B.
        'src/main/help-docs/**': {
          lines: 92,
          functions: 92,
          statements: 89,
          branches: 70,
        },
        // citations ~93.8 L / 100 F / 93.8 S / 90 B.
        'src/main/citations/**': {
          lines: 85,
          functions: 90,
          statements: 85,
          branches: 80,
        },
        // images ~100 L / 83.3 F / 95 S / 85 B (the remote-image cache).
        'src/main/images/**': {
          lines: 90,
          functions: 75,
          statements: 86,
          branches: 76,
        },
        // youtube ~100 L / 66.7 F / 95.5 S / 100 B (the thumbnail cache). The
        // function floor is low because the file has three of them.
        'src/main/youtube/**': {
          lines: 90,
          functions: 58,
          statements: 86,
          branches: 88,
        },
        // menu ~100 L / 100 F / 100 S / 89.5 B (accelerator parsing; `menu.ts`
        // itself sits at `src/main/*.ts` and is not in this directory).
        'src/main/menu/**': {
          lines: 90,
          functions: 90,
          statements: 90,
          branches: 80,
        },
        // tools ~80.6 L / 83.3 F / 77.1 S / 83.3 B (the thinking-tool executor).
        'src/main/tools/**': {
          lines: 72,
          functions: 75,
          statements: 69,
          branches: 74,
        },
        // formatter ~57.7 L / 69.2 F / 57.3 S / 41.7 B — the one entry here
        // that records a WEAKNESS rather than protecting a strength. The
        // format-folder orchestrator's per-file walk, its anchor-rename
        // fan-out, and most of its error handling have no test. The floor is
        // set at the current number on purpose: it cannot fix the gap, but it
        // stops it widening and makes it visible in this file next to
        // neighbours in the 80s and 90s. Raise it when the tests land.
        'src/main/formatter/**': {
          lines: 50,
          functions: 61,
          statements: 50,
          branches: 34,
        },
        // Two per-file floors below, for the same reason twice: the glob above
        // is an aggregate, and an aggregate cannot fail on account of one file.
        // Both of these were comfortably carried by their neighbours while
        // sitting at 0% branches themselves.
        //
        // `PROPOSAL_APPROVE` is the single channel through which a human
        // confirms an LLM write — the Trust Principle's enforcement point. The
        // glob was met by the other 23 registrars while this file sat at 25%
        // statements / 0% branches, its only test reference being the shared
        // no-project contract (#1924). Now 100% across the board via
        // `tests/main/ipc/register-proposals.test.ts`; floors sit just under so
        // a new defensive branch won't flap, but the approve/reject arms cannot
        // quietly go untested again.
        'src/main/ipc/register-proposals.ts': {
          lines: 95,
          functions: 95,
          statements: 95,
          branches: 90,
        },
        // `helpers.ts` is the sharper case: sixteen registrar tests `vi.mock`
        // this module, so the aggregate was satisfied by the very tests that
        // mocked it out, while the module that *implements* the `withRootPath`
        // vs `withRootPathOr` policy sat at 6.55% statements / 0% branches —
        // the exact conflation the glob's own comment says the branch floor
        // exists to catch (#1926). It also owns `reindexFile`, whose
        // graph/search/vectors fan-out is the one that drifted in #1892. Now
        // 100% across the board via `tests/main/ipc/helpers.test.ts`.
        'src/main/ipc/helpers.ts': {
          lines: 95,
          functions: 95,
          statements: 95,
          branches: 90,
        },
        // A third case of the same shape: six of this file's eleven
        // approve-and-apply draft handlers had ZERO test references anywhere
        // (#1900) — exactly the "does it go through the approval engine, and
        // can the gate be skipped" path CLAUDE.md's LLM/Graph checklist asks
        // about. Aggregate coverage from `register-conversation.test.ts`
        // mocking this module out (to test its OWN two handlers) hid that the
        // module implementing those six handlers was itself barely exercised.
        // Now 100% L / 100% F / 100% S / 87.75% B via
        // `register-conversation-drafts.test.ts` (channel-level coverage for
        // all 11 handlers) and `register-conversation-drafts-write-guard.test.ts`
        // (the one handler that arms `withLLMContext`, against the real graph
        // module). Floors sit just under so a regression can't quietly widen
        // the gap again.
        'src/main/ipc/register-conversation-drafts.ts': {
          lines: 90,
          functions: 90,
          statements: 90,
          branches: 78,
        },
        // A fourth case of the same shape (#1901): 10 of this file's 12
        // channels had ZERO test references anywhere, including
        // REFACTOR_AUTO_TAG_APPLY / REFACTOR_AUTO_LINK_INBOUND_APPLY — the two
        // that delegate to the LLM apply paths CLAUDE.md's Write Guard section
        // names as arming `withLLMContext`. That guard now has its own
        // dedicated test against a real graph
        // (`tests/main/llm/auto-tag-auto-link-write-guard.test.ts`); this file
        // is the shallow delegation coverage for all 12 IPC channels
        // (`register-refactor.test.ts`). 100% across the board; floors sit
        // just under.
        'src/main/ipc/register-refactor.ts': {
          lines: 90,
          functions: 90,
          statements: 90,
          branches: 74,
        },
        // The other #1901 gap `ipc-registrar-coverage.test.ts` named:
        // TEMPLATES_LIST / TEMPLATES_SAVE_AS had no test anywhere (only
        // TEMPLATES_GET was covered, by the shared no-project contract test).
        // Now 100% across the board via `register-templates.test.ts`
        // (TEMPLATES_LIST / TEMPLATES_SAVE_AS) plus `no-project-contract.test.ts`
        // (TEMPLATES_GET's null/found/error branches); floors sit just under.
        'src/main/ipc/register-templates.ts': {
          lines: 90,
          functions: 90,
          statements: 90,
          branches: 90,
        },
        // A fifth case of the same shape (QA #2055): SHELL_OPEN_EXTERNAL's
        // protocol allowlist ("don't let anyone coerce us into opening
        // file://, javascript:, etc") had ZERO test references — not the
        // allow path, not the reject path, not a malformed URL. The
        // path-traversal-guarded handlers (SHELL_REVEAL_FILE et al.) had
        // decent coverage from `register-shell.test.ts`, which hid that the
        // file sat at 42.85% statements / 27.27% branches overall — this file
        // has no directory of its own to share an aggregate with, so nothing
        // surfaced the gap. Now 100% across the board via the expanded
        // `register-shell.test.ts` (protocol allowlist, all three
        // SHELL_OPEN_IN_TERMINAL platform branches including the Linux→xterm
        // spawn-error fallback, and EXPORT_CSV's save-dialog + write path);
        // floors sit just under.
        'src/main/ipc/register-shell.ts': {
          lines: 95,
          functions: 95,
          statements: 95,
          branches: 90,
        },
        // Neglected top-level main modules — previously unfenced (#1100 / QA
        // H1). These sit at `src/main/*.ts` (no directory of their own), so
        // each gets its own per-file floor set ~10pts below the measured-at-
        // floor-time numbers (in parens). The security trio is a genuine
        // remote-content trust boundary, so its floors run high.
        // security.ts ~100 L / 100 F / 100 S / 86 B.
        'src/main/security.ts': {
          lines: 90,
          functions: 90,
          statements: 90,
          branches: 72,
        },
        // system-audio-tap.ts 100 L / 100 F / 99 S / 94 B (2026-12-05, #2985).
        // The Core Audio tap helper's lifecycle and the per-platform answer
        // to "can this machine record system audio" — what decides whether a
        // meeting recording promises the other side of the call.
        'src/main/system-audio-tap.ts': {
          lines: 90,
          functions: 90,
          statements: 90,
          branches: 84,
        },
        // security-helpers.ts ~100 across the board.
        'src/main/security-helpers.ts': {
          lines: 92,
          functions: 90,
          statements: 92,
          branches: 88,
        },
        // plugin-sessions.ts 94 L / 88 F / 92 S / 82 B (#2825, #2827). The
        // composition root for plugin sessions: where a plugin's port, its
        // writes and its host events reach the app — a trust boundary.
        'src/main/plugin-sessions.ts': {
          lines: 85,
          functions: 78,
          statements: 83,
          branches: 72,
        },
        // plugins-apply.ts ~96 L / 80 F / 88 S / 69 B (#2830, when it crossed
        // 150 lines): applies a plugin change to every seam, window and host.
        'src/main/plugins-apply.ts': {
          lines: 87,
          functions: 70,
          statements: 79,
          branches: 59,
        },
        // plugin-worker-host.ts ~79 L / 72 F / 80 S / 74 B (#2830). Where a
        // plugin's logic runs: the deadline that stops a loop, the idle stop,
        // the queue. The Electron view itself is the e2e's.
        'src/main/plugin-worker-host.ts': {
          lines: 71,
          functions: 64,
          statements: 72,
          branches: 66,
        },
        // plugin-code-check.ts ~100 L / 100 F / 99 S / 81 B (#2833). `plugin
        // check`'s code stage: what fails a plugin (a call past what it
        // declares) and what only warns. The real worker host is the e2e's.
        'src/main/plugin-code-check.ts': {
          lines: 90,
          functions: 90,
          statements: 89,
          branches: 72,
        },
        // plugin-ingestors.ts ~100 L / 100 F / 100 S / 99 B, and
        // plugin-exporters.ts ~100 L / 100 F / 94 S / 90 B (#2647, #2648,
        // #2880): what a plugin's parser or writer (a handler, or its MCP tool)
        // returns, checked before Minerva writes a Source or a file.
        'src/main/plugin-ingestors.ts': {
          lines: 90,
          functions: 90,
          statements: 90,
          branches: 89,
        },
        'src/main/plugin-exporters.ts': {
          lines: 90,
          functions: 90,
          statements: 85,
          branches: 80,
        },
        // core-plugins.ts ~82 L / 61 F / 84 S / 85 B (#2891, past 150 lines
        // with Local MCP servers): which core plugins are wired up, and the
        // one-time keep-on checks. The uncovered functions are the view-only
        // plugins' no-op activations and the real keep-on predicates.
        'src/main/core-plugins.ts': {
          lines: 74,
          functions: 52,
          statements: 76,
          branches: 76,
        },
        // plugin-llm-propose.ts ~100 L / 100 F / 100 S / 97 B (#2858): a
        // plugin's model request, what it may file and when it's refused.
        'src/main/plugin-llm-propose.ts': {
          lines: 92,
          functions: 92,
          statements: 92,
          branches: 88,
        },
        // plugin-inspections.ts ~100 L / 100 F / 96 S / 90 B (#2831). A
        // plugin's check written as code: the read-only cap, the answer turned
        // into findings, and a failure kept to one finding.
        'src/main/plugin-inspections.ts': {
          lines: 90,
          functions: 90,
          statements: 86,
          branches: 80,
        },
        // path-containment.ts ~95 L / 100 F / 94 S / 93 B (#2398). The
        // thoughtbase containment guard (moved out of notebase/fs.ts so the
        // graph/search/embeddings walkers can share it) — a trust boundary,
        // so it gets its own floor rather than riding a directory glob.
        'src/main/path-containment.ts': {
          lines: 90,
          functions: 90,
          statements: 88,
          branches: 86,
        },
        // privileged-sites.ts ~97 L / 100 F / 96 S / 92 B (#1100 added the test).
        'src/main/privileged-sites.ts': {
          lines: 88,
          functions: 90,
          statements: 86,
          branches: 80,
        },
        // auto-update.ts ~85 L / 89 F / 82 S / 69 B (the Squirrel apply path
        // can't run without two published releases, hence the lower floors).
        'src/main/auto-update.ts': {
          lines: 75,
          functions: 78,
          statements: 72,
          branches: 58,
        },
        // Loose `src/main/*.ts` modules (#2368). The enrollment test used to
        // police directories only, so these sat under the 45%-lines global
        // backstop alone. `coverage-floor-enrollment.test.ts` now requires a
        // per-file entry for every loose module of 150+ lines; the one
        // exception (main.ts, 0%) is listed there with a reason, and that
        // list may only shrink.
        //
        // safe-fetch.ts ~97.2 L / 93.0 S / 77.8 F / 85.7 B — the SSRF guard for
        // every main-process fetch of an untrusted URL (#2566).
        'src/main/safe-fetch.ts': {
          lines: 88,
          statements: 84,
          functions: 68,
          branches: 76,
        },
        // legacy-storage-migration.ts ~96.4 L / 93.8 S / 93.3 F / 87.5 B —
        // the one-time file:// → app:// localStorage carry (#2564).
        'src/main/legacy-storage-migration.ts': {
          lines: 86,
          statements: 84,
          functions: 84,
          branches: 78,
        },
        // menu.ts ~36.4 L / 36.4 S / 23.6 F / 48.0 B — the native command
        // surface #2233 cares about. Low, and recorded as such: the template
        // builders are exercised (menu-rebuild-io, menu-shortcuts), the
        // click handlers mostly aren't. Floors sit 3 under measured (#2368),
        // tighter than the usual 8-10 for a single file, so the one real
        // number here can't erode while nobody is looking at it.
        // legacy-storage-migration.ts ~96.4 L / 93.8 S / 93.3 F / 87.5 B —
        // the one-time file:// → app:// localStorage carry (#2564).
        'src/main/legacy-storage-migration.ts': {
          lines: 86,
          statements: 84,
          functions: 84,
          branches: 78,
        },
        'src/main/menu.ts': {
          lines: 33,
          statements: 33,
          functions: 20,
          branches: 45,
        },
        // window-manager.ts ~60.9 L / 58.4 S / 39.4 F / 46.3 B (#2368).
        // Floors 3 under measured, as for menu.ts.
        'src/main/window-manager.ts': {
          lines: 57,
          statements: 55,
          functions: 36,
          branches: 43,
        },
        // The rest of the 150+-line loose modules, already well covered
        // (#2368); floors ~8-10 under measured per the single-file rule.
        // project-context.ts ~88.7 L / 89.1 S / 80.0 F / 100 B.
        'src/main/project-context.ts': {
          lines: 80,
          statements: 80,
          functions: 70,
          branches: 90,
        },
        // project-config.ts ~96.9 L / 96.6 S / 94.1 F / 88.5 B.
        'src/main/project-config.ts': {
          lines: 88,
          statements: 88,
          functions: 85,
          branches: 80,
        },
        // maintenance-commands.ts 100 L / 100 S / 100 F / 100 B (#2407). The
        // five commands #2233 pulled out of menu click handlers — the one
        // implementation behind both the native menu and the maintenance /
        // graph-export channels. Both registrar tests mock it, so until
        // maintenance-commands.test.ts ran it for real it sat at 0%. Floors
        // 10 under measured, per the single-file rule.
        'src/main/maintenance-commands.ts': {
          lines: 90,
          statements: 90,
          functions: 90,
          branches: 90,
        },
        // saved-queries.ts ~95.7 L / 95.4 S / 95.7 F / 83.9 B.
        'src/main/saved-queries.ts': {
          lines: 87,
          statements: 87,
          functions: 87,
          branches: 75,
        },
        // watch-handlers.ts ~94.7 L / 93.3 S / 93.3 F / 91.7 B.
        'src/main/watch-handlers.ts': {
          lines: 86,
          statements: 85,
          functions: 85,
          branches: 83,
        },
        // src/cli/** ~82.2 L / 78.0 S / 79.6 F / 69.2 B across 10 files
        // (#2368) — the `pnpm cli` eval/MCP entry points, previously with no
        // glob of their own. Floors ~4-5 under measured. Weakest files:
        // run.ts 75.5 L, eval-context.ts 66.3 L; main.ts (11 lines, the
        // process entry) is 0%.
        'src/cli/**': {
          lines: 78,
          statements: 74,
          functions: 75,
          branches: 65,
        },
        // Renderer tree — every Svelte component plus the rune stores under
        // `lib/stores/`, the largest user-facing defect surface and previously
        // the least-gated (#1094 / QA C1). Floors sit below the measured-at-
        // floor numbers with extra headroom because this tree is volatile (a
        // single new component moves the needle): a mass test deletion or a
        // large untested addition still fails CI. Ratcheted at #1451 after unit-testing bucket A (pure-lib
        // helpers: preview/markdown-config + hydrate, editor/formatting +
        // sparql-autocomplete, tools/context, find-excerpt-range) lifted the
        // measured numbers to ~42% L / ~41% F / ~43% S / ~35% B (from ~36/39/
        // 35/31). Ratchet upward again as bucket B (store/ops spine, #1452) and
        // the approval-proposal UI gain tests.
        //
        // Ratcheted 2026-08-26 (#1932): measured 57.8% L, set to 53% (3-5 pt margin).
        // Re-ratcheted 2026-09-27 (#2360): measured 64.2 L / 63.9 S / 61.2 F /
        // 53.2 B, against floors of 53/42/40/34 — a 19-point branch collapse
        // would have passed. Floors now sit ~4 under every metric.
        // src/preload — the whole renderer↔main bridge. It sat at 0.5% L
        // under a names-only snapshot, which could not see two same-signature
        // methods with swapped channels or a dropped argument. #2367's
        // behavioural test (tests/preload/preload-behaviour.test.ts) calls
        // every leaf and asserts the channel + forwarded args; measured
        // 99.7 L / 99.8 S / 100 F / 90 B. The floor is what says a new leaf
        // was actually reached by it.
        'src/preload/**': {
          lines: 95,
          functions: 95,
          statements: 95,
          branches: 80,
        },
        'src/renderer/**': {
          lines: 60,
          functions: 57,
          statements: 60,
          branches: 49,
        },
        // src/renderer/lib/components/** ~54.9 L / 57.8 S / 58.0 F / 41.7 B
        // (#2360). The `src/renderer/**` aggregate above is carried by
        // `lib/app` and `lib/stores` in the 80s, so the component tree — 138
        // files, the largest and least-tested part of the renderer — could
        // fall a long way without moving it ("a glob cannot fail on account of
        // one file", CLAUDE.md #2239). Floors ~3-4 under measured.
        'src/renderer/lib/components/**': {
          lines: 51,
          statements: 54,
          functions: 54,
          branches: 38,
        },
        // Per-file floors on the 1000+-line renderer components (#1613). The
        // `src/renderer/**` aggregate above is met by the many small, well-
        // tested files, so a large component sitting near 0% — or silently
        // rotting from a real number back toward it — never trips the aggregate
        // net. These per-file gates catch that: each is a genuine defect surface
        // (the editor, the markdown preview, the source browser, the settings
        // shell, the frontmatter editor) whose own coverage can't regress
        // unnoticed. Files matching a specific path here are still counted in the
        // `src/renderer/**` aggregate — this only adds a stricter per-file check.
        // Baselines established by the render/smoke tests added in #1613 (the
        // #1597 SourceDetail test is the template); floors sit ~8-10pts below the
        // measured-at-floor-time v8 numbers (in parens) so a small refactor won't
        // flap but a real regression fails. Ratchet upward as these gain tests.
        //
        // Editor.svelte ~40.4 L / 37.9 S / 33.0 F / 25.5 B. Retuned UP from the
        // #1625 floor (25 L): #1903 extracted the ~150-line imperative
        // view-command API (openFind, gotoLineColumn, insertText, etc.) into
        // `editor/view-commands.ts`, which — unlike the extraction above —
        // wasn't itself exercised by Editor.test.ts (0% there too, both
        // before and after: the coverage gap moved file, it didn't close).
        // Removing that untested block raised Editor.svelte's own ratio, so
        // per this block's own "ratchet upward as these gain tests" rule the
        // floor moves up too — floors sit ~7-8pts under the new measured.
        'src/renderer/lib/components/Editor.svelte': {
          lines: 33,
          statements: 30,
          functions: 25,
          branches: 18,
        },
        // EditorContextMenu.svelte — the extracted right-click menu (#1625),
        // exercised end-to-end by the Editor render test. ~56.3 L / 45.2 S /
        // 20.0 F / 26.5 B; floors ~6-8pts below.
        'src/renderer/lib/components/EditorContextMenu.svelte': {
          lines: 48,
          statements: 38,
          functions: 12,
          branches: 18,
        },
        // Preview.svelte ~54.8 L / 50.3 S / 41.6 F / 37.1 B. Retuned UP from
        // the #1597-era floor (30 L): #1904 extracted the ~240-line click-
        // routing table (handleClick + its per-selector handlers, plus the
        // fence-run pipeline) into `preview/click-routing.ts`, which raised
        // Preview.svelte's own ratio the same way #1903's Editor.svelte
        // extraction did — floors sit ~7-8pts under the new measured.
        // click-routing.ts itself gets no floor entry: Preview.test.ts
        // exercises it only lightly (~14% L/S/F/B, via simulated clicks),
        // matching the accepted gap on other extracted-but-thin editor/
        // preview Ops modules (context-menu.ts, build-extensions.ts).
        'src/renderer/lib/components/Preview.svelte': {
          lines: 47,
          statements: 43,
          functions: 34,
          branches: 29,
        },
        // SourceDetail.svelte ~40.2 L / 33.7 S / 27.0 F / 25.8 B (#1597).
        'src/renderer/lib/components/SourceDetail.svelte': {
          lines: 30,
          statements: 24,
          functions: 18,
          branches: 16,
        },
        // SourcesPanel.svelte ~52.4 L / 47.4 S / 40.4 F / 42.2 B. Retuned UP
        // (issue #2048): split the collections/smart-collections tree and the
        // reading-queue section out into CollectionsTree.svelte and
        // ReadingQueueSection.svelte (1298 → 789 lines). Neither extraction was
        // itself exercised by SourcesPanel.test.ts's black-box render test at
        // the time — same shape as #1903/#1904's Editor.svelte/Preview.svelte
        // extractions — removing the untested code raised the remaining file's
        // own ratio; floors sit ~8pts under the new measured.
        'src/renderer/lib/components/SourcesPanel.svelte': {
          lines: 44,
          statements: 39,
          functions: 32,
          branches: 34,
        },
        // The two extractions above got their own dedicated tests (#2057),
        // closing the gap #2057 named: a large split-out component with no
        // per-file floor is exactly the "hides inside the aggregate" shape
        // this whole block exists to catch.
        //
        // CollectionsTree.svelte ~89.5 L / 89.5 S / 92.9 F / 71.2 B (measured
        // as % Stmts/Branch/Funcs/Lines above: 89.53/71.15/92.85/90.19). Was
        // 27.19% statements / 13.46% branches before `CollectionsTree.test.ts`
        // — the create/rename/delete flows for both manual and smart
        // collections, and the smart-collection editor dialog (mounted for
        // real, not mocked), had zero coverage of their own.
        'src/renderer/lib/components/CollectionsTree.svelte': {
          lines: 80,
          statements: 78,
          functions: 82,
          branches: 60,
        },
        // ReadingQueueSection.svelte: 100% across the board via
        // `ReadingQueueSection.test.ts` (was 93.18/37.5/92.3/92.3 from
        // SourcesPanel.test.ts's incidental queue-view-click coverage alone;
        // the collapse/expand toggle had no direct test). Floors sit just
        // under so a regression can't quietly widen the gap again.
        'src/renderer/lib/components/ReadingQueueSection.svelte': {
          lines: 95,
          statements: 95,
          functions: 95,
          branches: 90,
        },
        // The proposal draft cards (#2360) — the "human confirms" half of the
        // Trust Principle, where the user sees what an LLM proposal would do
        // and approves or rejects it. #2354 took them from 0% (DraftCards
        // 13.8% L) to ~100% lines. Same shape as ReadingQueueSection above:
        // lines/statements/functions just under 100, branches ~8 under their
        // measured number (v8 counts Svelte template branches the tests don't
        // all take).
        //
        // DraftCards.svelte ~99.6 L / 99.8 S / 99.5 F / 85.4 B.
        'src/renderer/lib/components/conversations/DraftCards.svelte': {
          lines: 95,
          statements: 95,
          functions: 95,
          branches: 77,
        },
        // DeleteDraftCard.svelte 100 L / 100 S / 100 F / 87.1 B.
        'src/renderer/lib/components/DeleteDraftCard.svelte': {
          lines: 95,
          statements: 95,
          functions: 95,
          branches: 79,
        },
        // NoteBodyDraftCard.svelte 100 L / 100 S / 100 F / 86.5 B.
        'src/renderer/lib/components/NoteBodyDraftCard.svelte': {
          lines: 95,
          statements: 95,
          functions: 95,
          branches: 78,
        },
        // ReorgDraftCard.svelte 100 L / 100 S / 100 F / 80.4 B.
        'src/renderer/lib/components/ReorgDraftCard.svelte': {
          lines: 95,
          statements: 95,
          functions: 95,
          branches: 72,
        },
        // RefactorDraftCard.svelte 100 L / 100 S / 100 F / 90.0 B.
        'src/renderer/lib/components/RefactorDraftCard.svelte': {
          lines: 95,
          statements: 95,
          functions: 95,
          branches: 82,
        },
        // SettingsDialog.svelte ~77.1 L / 80.8 S / 58.1 F / 47.8 B (the shell;
        // extracted panels carry their own tests + the #999/#1094 aggregate).
        'src/renderer/lib/components/SettingsDialog.svelte': {
          lines: 68,
          statements: 70,
          functions: 48,
          branches: 38,
        },
        // PropertiesPanel.svelte ~89.9 L / 86.2 S / 88.8 F / 59.5 B.
        'src/renderer/lib/components/right-sidebar/PropertiesPanel.svelte': {
          lines: 80,
          statements: 76,
          functions: 78,
          branches: 50,
        },
      },
    },
  },
});
