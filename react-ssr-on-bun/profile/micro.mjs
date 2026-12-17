// Isolates the stages of React Router's default document path for the /table/:rows page, run from /app.
// usage: <node|bun> micro.mjs [dom=auto|node]   (dom=node loads react-dom's Node.js build explicitly)
import { createRequire } from "node:module";
import { PassThrough, Writable } from "node:stream";
const require = createRequire("/app/package.json");
const React = require("react");
const domArg = (process.argv.find((a) => a.startsWith("dom=")) || "dom=auto").slice(4);
const domPath = domArg === "node" ? "/app/node_modules/react-dom/cjs/react-dom-server.node.production.js" : "react-dom/server";
const { renderToPipeableStream } = require(domPath);
const { createReadableStreamFromReadable, writeReadableStreamToWritable } = await import("/app/node_modules/@react-router/node/dist/index.js");
const { encode } = await import("/app/node_modules/react-router/dist/production/vendor/turbo-stream-v2/turbo-stream.js");
const h = React.createElement;
const runtime = typeof Bun !== "undefined" ? `bun ${Bun.version}` : `node ${process.version}`;

function data(rows) {
  const items = [];
  for (let i = 1; i <= rows; i++) items.push({ id: i, name: `Item ${i}`, price: (i * 1.5).toFixed(2) });
  return { rows, items };
}
function Table({ d }) {
  return h("html", null, h("body", null, h("h1", null, "Table ", d.rows),
    h("table", null, h("thead", null, h("tr", null, h("th", null, "Id"), h("th", null, "Name"), h("th", null, "Price"))),
      h("tbody", null, d.items.map((it) => h("tr", { key: it.id }, h("td", null, it.id), h("td", null, it.name), h("td", null, it.price)))))));
}
let chunks = 0, bytes = 0;
const sink = () => new Writable({ write(c, e, cb) { chunks++; bytes += c.length; cb(); }, writev(cs, cb) { chunks += cs.length; cb(); } });

// A: render to a Node Writable directly (React's own pipe; no bridge).
function renderPipe(rows) {
  return new Promise((res, rej) => {
    const w = sink(); w.on("finish", res);
    const { pipe } = renderToPipeableStream(h(Table, { d: data(rows) }), { onShellReady() { pipe(w); }, onShellError: rej });
  });
}
// B: the default entry.server + @react-router/node path: PassThrough -> Web ReadableStream -> Node Writable.
function renderBridge(rows) {
  return new Promise((res, rej) => {
    const { pipe } = renderToPipeableStream(h(Table, { d: data(rows) }), {
      onShellReady() {
        const body = new PassThrough();
        const stream = createReadableStreamFromReadable(body);
        writeReadableStreamToWritable(stream, sink()).then(res, rej);
        pipe(body);
      }, onShellError: rej });
  });
}
// C: turbo-stream encode of the loader data, read to the end (what React Router inlines for hydration).
async function turbo(rows) {
  const r = encode(data(rows)).getReader();
  for (;;) { const { done, value } = await r.read(); if (done) break; chunks++; bytes += value.length; }
}
// D: loader data only (baseline for C).
async function dataOnly(rows) { data(rows); }

async function time(fn, rows, n) {
  for (let i = 0; i < Math.min(n, 200); i++) await fn(rows);
  chunks = bytes = 0;
  const t0 = process.cpuUsage(), w0 = performance.now();
  for (let i = 0; i < n; i++) await fn(rows);
  const c = process.cpuUsage(t0), w = performance.now() - w0;
  return { cpu: (c.user + c.system) / n, wall: (w * 1000) / n, chunks: chunks / n, bytes: bytes / n };
}
console.log(`# ${runtime}, react-dom/server build: ${domArg === "node" ? "node (forced)" : "resolved by the runtime"}`);
console.log("stage            rows  cpu/op(us)  wall/op(us)  chunks/op  us/extra-row(cpu)");
for (const [name, fn] of [["data", dataOnly], ["turbo-encode", turbo], ["render->pipe", renderPipe], ["render->bridge", renderBridge]]) {
  const a = await time(fn, 100, 600), b = await time(fn, 1000, 300);
  for (const [rows, r] of [[100, a], [1000, b]])
    console.log(`${name.padEnd(16)} ${String(rows).padStart(4)} ${r.cpu.toFixed(0).padStart(11)} ${r.wall.toFixed(0).padStart(12)} ${r.chunks.toFixed(0).padStart(10)}` + (rows === 1000 ? `  ${((b.cpu - a.cpu) / 900).toFixed(2)}` : ""));
}
