# React SSR on Bun: 15,000 writes instead of 14

On Bun, React Router's default server spends about four times more CPU per rendered element than on Node.js. React DOM's Bun build passes every small piece of HTML to its destination unbuffered, and React Router's default Node.js entry sends each piece through a chain of stream adapters.

Reported upstream:

- React: [react/react#38817](https://github.com/react/react/issues/38817)
- React Router: [remix-run/react-router#15971](https://github.com/remix-run/react-router/issues/15971)

## Versions

React and React DOM 19.3.1 (also checked on `19.3.0-canary-e1dc39a0-20261216`), React Router 8.5.4 with `@react-router/node` and `@react-router/express` 8.5.4, Bun 1.4.5 and Node.js 24.24.0 in containers, Bun 1.4.4 and Node.js 22.23.5 for the standalone reproduction.

## Machine

A shared cloud virtual machine: 4 vCPU Intel Xeon @ 2.30 GHz, 15.7 GB, Linux 6.18. Not a dedicated machine: absolute times are noisy, and only the ratios between variants measured in the same session are meant to be read. The dedicated-machine reference for the symptom is [Putnami/bench](https://github.com/Putnami/bench): 5.3 µs per extra row on Node.js ([2026-12-16-web-reference](https://github.com/Putnami/bench/tree/main/results/2026-12-16-web-reference)) against 20.7 µs on Bun ([2026-12-16-web-bun](https://github.com/Putnami/bench/tree/main/results/2026-12-16-web-bun)).

## The cause

`react-dom` resolves `react-dom/server` through its `exports` field: `server.node.js` on Node.js, `server.bun.js` on Bun, where the `"bun"` condition matches first. The Node.js build gathers output in a 4 KB buffer; the Bun build writes each chunk as it comes:

```js
// react-dom-server.bun.production.js
function writeChunk(destination, chunk) {
  0 !== chunk.length && destination.write(chunk);
}
```

React Router's default Node.js entry pipes `renderToPipeableStream` into a `PassThrough`, turns it into a Web `ReadableStream` (`createReadableStreamFromReadable`) and writes that to the response (`writeReadableStreamToWritable`). Each chunk then costs a `Buffer.from`, an `enqueue`, a `reader.read()`, about three promises and a native `res.write`.

## Results

### Standalone reproduction, no framework ([`repro/`](repro/), [`repro/results.txt`](repro/results.txt))

A 1000-row table rendered with `renderToPipeableStream`, `NODE_ENV=production`:

| Runtime and React DOM build | Writes per render | CPU per extra row, straight to a `Writable` | CPU per extra row, through `PassThrough` and `Readable.toWeb` |
|---|---|---|---|
| Node.js 22, Node.js build | 14 | 1.7 µs | 1.6 µs |
| Bun 1.4.4, Bun build (the default) | 15,016 | 4.4 µs | 14.5 µs |
| Bun 1.4.4, Node.js build loaded by its path | 14 | 2.1 µs | 2.3 µs |

### Profile of the React Router application ([`profile/`](profile/))

`/table/1000`, share of busy CPU ([`profile/analysis-table1000.txt`](profile/analysis-table1000.txt)):

| | Node.js | Bun |
|---|---|---|
| `writeReadableStreamToWritable` | about 2 % | 48 % |
| The response's `write` | | 22 % |
| React's `writeChunk` | 9 % | 17 % |
| The render itself | 39 % | about 7 % |
| Loader data encoding (turbo-stream) | 24 % | 9.5 % |

Bun's profiler records no idle samples and repeats frames on recursion: its shares are approximate, their order is not. On Bun, pointing the server build's `react-dom/server` import at React DOM's Node.js build takes `/table/1000` from 40.8 ms to 8.7 ms of CPU per request, with the same HTML ([`results/e2e-bun-dom-node.txt`](results/e2e-bun-dom-node.txt)).

### Two fixes in `entry.server.tsx` ([`app/`](app/), [`results/fixes-load.txt`](results/fixes-load.txt))

- **A, buffered bridge** ([`app/entries/a-buffered.entry.server.tsx`](app/entries/a-buffered.entry.server.tsx)): the default Node.js entry with its `PassThrough` replaced by a `Transform` that gathers chunks into 16 KB buffers, and pushes what it holds when React calls `flush()`, so streaming is kept.
- **B, `renderToReadableStream`** ([`app/entries/b-readable-stream.entry.server.tsx`](app/entries/b-readable-stream.entry.server.tsx)): React Router's own entry for non-Node.js runtimes (`entry.server.web.tsx` of `@react-router/dev`), unchanged, served by the same `@react-router/express` server.

CPU per request, one keep-alive connection, 200 warm-up then 600 measured requests, median of 5 alternating repetitions; `res.write` calls counted separately ([`results/fixes-writes.txt`](results/fixes-writes.txt)):

| Variant | `/table/100` | `/table/1000` | CPU per extra row (range) | Response writes, 100 / 1000 rows |
|---|---|---|---|---|
| Bun, default entry | 5,782 µs | 37,938 µs | 35.6 µs (31.9–37.3) | 1,800 / 15,300 |
| Bun, fix A | 2,208 µs | 11,398 µs | 9.4 µs (9.0–14.3) | 3 / 7 |
| Bun, fix B | 2,403 µs | 10,003 µs | 8.5 µs (7.3–10.0) | 1 / 1 |
| Node.js, default entry | 2,410 µs | 6,947 µs | 5.0 µs (3.7–5.8) | 9 / 21 |

On Node.js, fix A gives 5.6 µs and fix B 4.7 µs per extra row. The visible text of `/`, `/table/100`, `/table/1000` and `/stream` is the same for every variant; `/stream` still streams (fallback at about 10 ms, resolved at about 29 ms, in all three). Without a crawler user agent, fix B's HTML is 1,094 bytes shorter: React inlines Suspense boundaries already resolved at the first read instead of sending them with `<template>` and its `$RC` script.

With either fix, Bun still costs about 1.7 times Node.js per row; that remainder is not attributed here.

### `renderToReadableStream` with the Bun build ([`profile/micro-rs.mjs`](profile/micro-rs.mjs), [`results/micro-readable-stream.txt`](results/micro-readable-stream.txt))

Consumed by `reader.read()`, by `new Response(stream).text()` or by `Bun.serve`, the Bun build costs 1.6 to 2.3 µs per extra row on Bun and its reader receives one chunk: Bun's direct stream gathers the writes. The Node.js build forced on Bun costs 1.9 to 3.1 µs, Node.js 2.0 to 2.9 µs. Unbuffered writes cost little when the destination is Bun's native stream; they cost a lot when it is a chain of Node.js-to-Web adapters.

## Reproduce

Standalone, with Node.js and Bun installed:

```sh
cd repro && npm install
NODE_ENV=production node repro.mjs
NODE_ENV=production bun repro.mjs
NODE_ENV=production bun repro.mjs dom=node
```

The application and the fixes, with git, Docker, Python 3 and `taskset`: [`app/run.sh`](app/run.sh) clones Putnami/bench at a pinned commit, builds its React Router subject (`web/subjects/react-router/render`, Dockerfile targets `minimal-bun` and `minimal`) with the default entry and with each fix, and measures them in alternating repetitions. [`app/count-writes.sh`](app/count-writes.sh) counts the response writes of one image.

The profile scripts ([`profile/analyze.py`](profile/analyze.py), [`profile/micro.mjs`](profile/micro.mjs), [`profile/micro-rs.mjs`](profile/micro-rs.mjs)) run inside a built image, from `/app`: the Node.js profile with `node --cpu-prof server.js`, the Bun profile with `bun --cpu-prof server.js`. `python3 profile/analyze.py <file.cpuprofile>` prints self and inclusive time by package and by function.
