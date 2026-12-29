
# Project to Context benchmarks

Run the deterministic benchmark with `A2C_BENCHMARK=1`.

```sh
pnpm exec vitest run packages/storage/test/project-conversion.benchmark.test.ts --silent=false
```

Each scenario ran five times on Windows with Node 26.14.0. Each fixture included a package manifest, a known entry point, and synthetic source files. The direct baseline listed the source directory and read the known manifest and entry point. The cold conversion included the overview, a focused excerpt, and approval and persistence through the storage API. The warm overview reused the prior snapshot. The incremental run changed the entry point and requested fresh evidence.

| Source files | Scenario | Median ms | p95 ms | Source reads | Response bytes | Estimated tokens |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 16 | Direct | 1.15 | 2.77 | 2 | 2,554 | 839 |
| 16 | Cold conversion | 274.93 | 347.75 | 2 | 3,164 | 1,137 |
| 16 | Warm overview | 26.35 | 29.44 | 0 | 2,570 | 922 |
| 16 | Incremental discovery | 28.85 | 31.63 | 1 | 3,296 | 1,201 |
| 300 | Direct | 1.65 | 2.19 | 2 | 7,014 | 3,019 |
| 300 | Cold conversion | 291.20 | 420.75 | 2 | 3,168 | 1,138 |
| 300 | Warm overview | 58.04 | 75.00 | 0 | 2,574 | 923 |
| 300 | Incremental discovery | 54.83 | 72.61 | 1 | 3,300 | 1,202 |
| 2,000 | Direct | 4.01 | 4.54 | 2 | 35,214 | 16,444 |
| 2,000 | Cold conversion | 661.39 | 829.03 | 2 | 3,171 | 1,139 |
| 2,000 | Warm overview | 240.48 | 452.55 | 0 | 2,577 | 923 |
| 2,000 | Incremental discovery | 266.51 | 280.18 | 1 | 3,303 | 1,203 |

Response sizes count logical discovery data. Approval diffs and serialized MCP envelopes are outside these figures. Source reads exclude metadata and validation I/O. The benchmark emits cache hits, visited entries, and cumulative worker peak RSS. The 2,000-file fixture reached about 142 MiB worker peak RSS, including the Vitest runtime.

Direct reads took less time on these fixtures. The 16-file direct baseline also used fewer estimated tokens than initial conversion. On larger fixtures the direct directory listing grew while discovery response size stayed near 3 KiB. The warm scan still enumerated the directory tree and reused its source details.

The fixture checks known manifest and entry-point facts. It does not compare model-generated documents, actual model tokens, different programming stacks, or live host rendering. Those require a fixed model and task run across representative repositories and clients.
