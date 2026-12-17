# Where Server Components spend server CPU, per rendered element

In Next.js 16.5.2, a table row rendered by a React Server Component costs about 8 times the server CPU of the same row rendered by the Pages Router. Each element is serialized into the RSC payload, parsed back into elements on the server, then rendered to HTML, and the garbage collector pays for keeping those copies alive. Rendering the rows in a Client Component that receives the plain data brings the cost close to the Pages Router.

## Versions

Next.js 16.5.2 (Turbopack build, standalone output), the React canary Next.js vendors for the App Router, React 19 for the Pages Router, Node.js 24.24.0. The App Router and Pages Router applications are the `next` and `next-pages` subjects of [Putnami/bench](https://github.com/Putnami/bench) at commit `73f1e72`, profile `minimal` (ETag, `X-Powered-By` and compression off).

## Machine

A shared cloud virtual machine: 4 vCPU Intel Xeon @ 2.30 GHz, 15.7 GB, Linux 6.18. The server is pinned to one core with 1 GiB of memory, the load runs on one keep-alive connection. Not a dedicated machine: only the ratios between variants measured in the same session are meant to be read. The dedicated-machine reference for the gap is the bench: 25.4 µs per extra row for the App Router, 3.6 µs for the Pages Router, 2.2 µs for React alone ([2026-12-16-web-reference](https://github.com/Putnami/bench/tree/main/results/2026-12-16-web-reference)).

## The page

`/table/:rows` builds `rows` items `{ id, name, price }` on the server and renders them as a `<table>`, one `<tr>` with three `<td>` per item ([the bench's spec](https://github.com/Putnami/bench/blob/main/web/SPEC.md)). The cost per extra row is the CPU time per request at 1000 rows minus that at 100 rows, divided by 900.

## Results

### Where the App Router's extra cost goes ([`results/profile/`](results/profile/))

V8 CPU profiles of `/table/100` and `/table/1000`, sampled every 250 µs after a warm-up of 1,500 requests. The App Router costs 34.3 µs per extra row of main-thread time, the Pages Router 4.0 µs:

| Where the time goes | Extra CPU per row | Share |
|---|---|---|
| Garbage collection | 12.7 µs | 42 % |
| Flight client, parsing the payload back into elements (`parseModel`, `reviveModel`) | 6.1 µs | 20 % |
| Flight server, serializing the tree into the payload (`writeToDedupeMap`, `resolveModel`, `renderModelDestructive`, `emitChunk`) | 6.0 µs | 20 % |
| HTML render in `react-dom/server`, beyond the Pages Router's | 2.3 µs | 8 % |
| Next.js inlining the payload into the HTML (`readInlineFlightData`) | 1.0 µs | 3 % |
| Streams and page code | 1.1 µs | 4 % |

Garbage collection at 1000 rows, counted outside the profiler ([`results/profile/app-gc-1000.cpu.json`](results/profile/app-gc-1000.cpu.json), [`results/profile/pages-gc-1000.cpu.json`](results/profile/pages-gc-1000.cpu.json)): the App Router allocates about 9.4 MB per request against 3.2 MB, keeps about 2.1 MB alive after each young-generation collection against 95 KB, runs 81 full collections per 1,000 requests against 2, and pauses 11.3 ms per request against 0.35 ms.

### Bytes of `/table/1000` ([`results/bytes/`](results/bytes/))

| | Pages Router | App Router | App Router, client table |
|---|---|---|---|
| HTML | 101,059 B | 245,617 B | 114,769 B |
| Data for hydration | 46,270 B (`__NEXT_DATA__`, the rows as JSON) | 191,019 B of script tags, 157,435 B decoded (the rows as a tree of elements) | about 60 KB of script tags, about 49 KB decoded (the rows as props of a client reference) |

### The fix: rows rendered by a Client Component ([`variant/`](variant/))

[`page.tsx`](variant/app/table/[rows]/page.tsx) stays a Server Component and builds the rows; [`rows-table.tsx`](variant/app/table/[rows]/rows-table.tsx), marked `'use client'`, receives them as a prop and renders the same markup. The visible text of `/table/1000` is the same. The payload then carries `["$","$L15",null,{"rows":1000,"items":[{"id":1,...}]}]`: a reference to the component and the plain array. The client gets one more chunk of 655 B (332 B gzip).

Process CPU per request, 1,500 warm-up requests then 3,000 at 100 rows and 2,000 at 1000 rows, no profiler, median of 3 alternating repetitions ([`results/runs/summary.txt`](results/runs/summary.txt)):

| | 100 rows | 1000 rows | CPU per extra row (range) | GC pause per extra row |
|---|---|---|---|---|
| App Router, rows in the Server Component | 7.08 ms | 40.20 ms | 36.0 µs (33.9–39.4) | 12.6 µs |
| App Router, rows in a Client Component | 4.73 ms | 10.82 ms | 6.8 µs (5.6–7.8) | 0.78 µs |
| Pages Router | 1.93 ms | 5.39 ms | 4.0 µs (3.6–4.5) | 0.33 µs |

In the variant's profile ([`results/profile/client-1000.analysis.txt`](results/profile/client-1000.analysis.txt), [`results/profile/client-slope.txt`](results/profile/client-slope.txt)), the per-row main-thread time is 4.8 µs: HTML render 1.48 µs, garbage collection 1.00 µs, Flight decode 0.76 µs, Flight encode 0.32 µs, inlining 0.27 µs. What remains above the Pages Router is decoding the payload once and its larger inline copy. The variant's fixed cost per request is about 0.5 ms higher than the original's, and the browser now renders the rows when it hydrates.

Process CPU includes V8's garbage collection helper threads, so these slopes run a little above the main-thread figures of the profile.

## Reproduce

With git, Docker and Node.js:

```sh
scripts/prepare.sh            # clones the bench at the pinned commit, builds the three servers under ctx/
scripts/session.sh            # 3 alternating repetitions, results in data/
CPU=3 scripts/run.sh app-prof-1000 app-router 3311 1000 2000 1   # one run with the CPU profiler
JSON_OUT=data/app-prof-1000.json node scripts/analyze.mjs data/app-prof-1000.cpuprofile ctx/app-router 2000
node scripts/slope.mjs data/app-prof-100.json data/app-prof-1000.json 100 1000
python3 scripts/payload.py data/app-prof-1000.html
```

`slope.mjs` reads the JSON that `analyze.mjs` writes with `JSON_OUT`, for a run at 100 rows and one at 1000 rows.

[`scripts/run.sh`](scripts/run.sh) serves one build's standalone output pinned to one core (`CPU`, default 3), warms it up, and measures inside a window that [`scripts/prof-hook.cjs`](scripts/prof-hook.cjs) opens and closes on `SIGUSR2`: process CPU, main-thread GC pauses by kind, and with the last argument `1`, a CPU profile. [`scripts/analyze.mjs`](scripts/analyze.mjs) maps minified frames back through the build's source maps. The profiles of this run are in [`profiles/`](profiles/), gzipped.
