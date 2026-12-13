# Performance baseline (A09/A10)

Run `npm run bench:performance` from the repository root on the same
machine before and after each optimization. Node dependencies must be
installed. No graphical session, Obsidian, private vault, clipboard or
network access is required. The build is refreshed first. Keep the JSON
results locally for comparison; do not commit machine-specific logs.

## Workload

Synthetic notes of 100, 1,000, 5,000 and 10,000 lines, including Markdown,
Wiki attachments, custom extension overrides, relative metadata lookup,
external file links, YouTube URLs, fenced code and inline code. Assertions
verify the expected numbers of conversions and visible links before timing.

| Metric | What is measured |
| --- | --- |
| convert_full | Whole-note transformation |
| convert_touched | Transformation for one changed link, including document protection scan |
| scan_external | Parsing renderable external links |
| decoration_cursor | Real CodeMirror state transaction, alternating cursor outside/inside link |
| decoration_doc_edit | Real CodeMirror state transaction, one-character edit in prose |
| convert_vault_cpu_only | 100 synthetic notes of 100 lines; transformation CPU cost only |

Three warmups per metric, 21 timed samples (11 for the synthetic vault),
nearest-rank p50 and p95 in milliseconds. JSON includes revision, Node
version, architecture, logical CPU count, note sizes and expected counts.
No timing thresholds in CI: VM scheduling, garbage collection, JIT and
background load can affect results. Repeat measurements when noisy.

## Limitations and next steps

The real built transformation code and CodeMirror state are exercised,
but the browser view/decoration adapter and metadata cache are mocked.
There is no DOM rendering, actual vault I/O, asynchronous preview dialog
or real Obsidian metadata lookup in this benchmark. E2E correctness remains
a separate requirement. Do not equate these times with whole UI latency.
Preserve full Markdown protection and exact edit semantics. Re-run the
25-case desktop suite after runtime changes.

## First baseline — 421930b (2026-12-13 UTC)

Measured on the isolated Linux x64 Fedora VM, Node 22.23.4, 4 logical CPUs.
Only aggregate synthetic results are recorded; no raw logs or user paths.
Each cell is p50 / p95 in milliseconds.

| Operation | 100 lines | 1,000 lines | 5,000 lines | 10,000 lines |
| --- | ---: | ---: | ---: | ---: |
| convert_full | 0.392 / 0.584 | 2.940 / 3.979 | 15.368 / 17.495 | 31.198 / 50.960 |
| convert_touched | 0.217 / 0.422 | 1.614 / 2.862 | 7.936 / 8.944 | 16.343 / 17.440 |
| scan_external | 0.248 / 0.571 | 1.921 / 2.128 | 9.225 / 9.828 | 19.488 / 23.299 |
| decoration_cursor | 0.283 / 0.639 | 1.882 / 2.110 | 9.965 / 13.311 | 19.576 / 23.437 |
| decoration_doc_edit | 0.296 / 0.641 | 1.858 / 2.158 | 9.612 / 9.811 | 20.319 / 23.877 |

Synthetic vault transformation: 28.838 / 31.399 ms (100 notes, 3,000 conversions).

## Optimization 1 — parsed external links

The cursor-only transaction previously serialized and scanned the entire
note. Cache parsed ranges by immutable CodeMirror Text identity using a
weak map local to the extension instance. The result is independent of
selection and external settings. Every new document identity is scanned
normally, including changes to surrounding fences/comments. Empty results
are cached too. Decorations still rebuild using the current main cursor;
this is not incremental Markdown parsing or viewport virtualization.
Regression tests cover unchanged-document reuse, cursor visibility,
fence changes, shifted offsets, separate documents and disabled-state edits.
Repeat the identical benchmark and 25 desktop cases before claiming a gain.
