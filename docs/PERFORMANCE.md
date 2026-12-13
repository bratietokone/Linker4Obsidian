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
The identical benchmark and all 25 desktop cases passed on c6e9342.

### Measured result — c6e9342 (CI 49170842113)

Same VM, Node and fixtures. Cells are p50 / p95 in milliseconds.

| Operation | 100 lines | 1,000 lines | 5,000 lines | 10,000 lines |
| --- | ---: | ---: | ---: | ---: |
| convert_full | 0.386 / 0.829 | 3.203 / 4.352 | 13.205 / 13.636 | 28.932 / 32.231 |
| convert_touched | 0.189 / 0.229 | 1.567 / 2.047 | 7.815 / 8.319 | 15.871 / 16.215 |
| scan_external | 0.224 / 0.371 | 1.946 / 2.097 | 8.935 / 9.701 | 18.276 / 18.824 |
| decoration_cursor | 0.010 / 0.097 | 0.042 / 0.118 | 0.055 / 0.071 | 0.074 / 0.099 |
| decoration_doc_edit | 0.417 / 0.799 | 2.026 / 2.531 | 9.638 / 12.435 | 19.571 / 20.440 |

Synthetic vault: 25.995 / 28.966 ms. The 10,000-line cursor median
improved about 265x (19.576 to 0.074 ms); p95 23.437 to 0.099 ms.
Other changes are not attributed to this optimization. Isolated desktop:
5/5 suites, 25/25 tests, 8.21 s.

## Optimization 2 — conservative neutral-line edit remapping

If every changed old/new line is unindented, nonblank ordinary text,
starts with a letter, contains only a narrow allowed character set, and
no line breaks were inserted or removed, reuse parsed external ranges and
map offsets through the actual CodeMirror ChangeSet. All other changes
fall back to the existing complete scan. This preserves the scanner's
state transitions for fences, frontmatter, quotes, lists, comments and
inline code. No new parser or dependency. Differential regression checks
compare mapped decorations with fresh full scans. This intentionally does
not accelerate edits within links, Markdown formatting or arbitrary prose.
### Measured result — 8043b70 (CI 49171278317)

Same VM, Node and fixtures. Cells are p50 / p95 in milliseconds.

| Operation | 100 lines | 1,000 lines | 5,000 lines | 10,000 lines |
| --- | ---: | ---: | ---: | ---: |
| convert_full | 0.415 / 0.600 | 2.991 / 3.434 | 14.943 / 20.784 | 31.275 / 34.150 |
| convert_touched | 0.199 / 0.284 | 1.611 / 1.766 | 8.091 / 9.092 | 16.868 / 19.059 |
| scan_external | 0.241 / 0.374 | 1.943 / 3.735 | 9.464 / 10.316 | 19.979 / 21.737 |
| decoration_cursor | 0.009 / 0.112 | 0.040 / 0.071 | 0.054 / 0.083 | 0.090 / 0.131 |
| decoration_doc_edit | 0.038 / 0.140 | 0.105 / 0.149 | 0.083 / 0.113 | 0.199 / 0.364 |

Synthetic vault: 32.149 / 33.357 ms. Isolated desktop: 5/5 suites,
25/25 tests in 9.96 s. The neutral edit median at 10,000 lines improved
from 19.571 to 0.199 ms; p95 from 20.440 to 0.364 ms. These timings do not
represent arbitrary edits or total UI latency. Unrelated timings vary
between runs.

## Optimization 3 — bounded transformation work

Prepare extension override sets once per transformation rather than per
link. Skip link matching on lines outside the touched ranges, retaining
the full Markdown protection scan and the URL delimiter end boundary.
No long-lived settings cache; metadata resolution stays live. Added
regression checks for changed settings, override precedence, delimiters
and protected regions. Repeat CI, benchmark and desktop suite.

Maintainer direction: optimize in reasonable bounds, prioritize clarity
and correctness, and avoid a new incremental parser, complex caching or
parallel processing without evidence of actual need. Further performance
work is deferred unless practical usage identifies a problem.

### Final measured result — 13aff3c (CI 49171739696)

Same VM, Node and fixtures. Cells are p50 / p95 in milliseconds.

| Operation | 100 lines | 1,000 lines | 5,000 lines | 10,000 lines |
| --- | ---: | ---: | ---: | ---: |
| convert_full | 0.401 / 0.820 | 2.959 / 5.570 | 13.700 / 17.622 | 28.908 / 33.888 |
| convert_touched | 0.122 / 0.169 | 0.924 / 1.292 | 4.777 / 5.269 | 9.955 / 11.063 |
| scan_external | 0.246 / 0.310 | 2.114 / 4.063 | 9.938 / 12.403 | 21.022 / 24.469 |
| decoration_cursor | 0.010 / 0.150 | 0.057 / 0.125 | 0.057 / 0.085 | 0.114 / 0.181 |
| decoration_doc_edit | 0.046 / 0.134 | 0.100 / 0.166 | 0.097 / 0.129 | 0.179 / 0.291 |

Synthetic vault: 25.526 / 27.033 ms. Desktop: 25/25 in 9.00 s.
A09/A10 bounded performance work is complete. At 10,000 lines, cursor
and neutral prose edit medians improved about 172x and 114x respectively
against the initial baseline; touched conversion improved about 1.64x.
Full scan timing varies and no regression conclusion is supported by a
single run. Further work requires practical evidence, including any
vault scan progress/cancellation redesign.
