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
The first baseline has not yet been measured. Optimize only after evidence;
preserve full Markdown protection and exact edit semantics. Re-run the
25-case desktop suite after runtime changes.
