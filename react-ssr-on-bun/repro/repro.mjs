// renderToPipeableStream writes once per 4 KB on the Node.js build of react-dom/server, once per chunk on its Bun build.
// usage: NODE_ENV=production node repro.mjs | NODE_ENV=production bun repro.mjs [dom=node]
// dom=node loads the Node.js build by its path, on either runtime.
import { createRequire } from "node:module";
import { PassThrough, Writable, Readable } from "node:stream";
const require = createRequire(import.meta.url);
const forceNode = process.argv.includes("dom=node");
const React = require("react");
const { renderToPipeableStream } = require(
  forceNode ? require.resolve("react-dom").replace(/index\.js$/, "cjs/react-dom-server.node.production.js") : "react-dom/server"
);
const version = require("react-dom/package.json").version;
const h = React.createElement;
const runtime = typeof Bun !== "undefined" ? `bun ${Bun.version}` : `node ${process.version}`;

function Table({ rows }) {
  const items = [];
  for (let i = 1; i <= rows; i++) items.push(h("tr", { key: i }, h("td", null, i), h("td", null, `Item ${i}`), h("td", null, (i * 1.5).toFixed(2))));
  return h("html", null, h("body", null, h("table", null, h("tbody", null, items))));
}
let writes = 0;
const sink = () => new Writable({ write(c, e, cb) { writes++; cb(); } });

// A: pipe straight into a Node.js Writable.
const direct = (rows) => new Promise((res, rej) => {
  const w = sink(); w.on("finish", res);
  const { pipe } = renderToPipeableStream(h(Table, { rows }), { onAllReady() { pipe(w); }, onShellError: rej });
});
// B: pipe through a PassThrough bridged to a Web ReadableStream, as framework adapters do.
const bridged = (rows) => new Promise((res, rej) => {
  const { pipe } = renderToPipeableStream(h(Table, { rows }), { onAllReady() {
    const pt = new PassThrough();
    const reader = Readable.toWeb(pt).getReader();
    (async () => { for (;;) { const { done } = await reader.read(); if (done) break; writes++; } })().then(res, rej);
    pipe(pt);
  }, onShellError: rej });
});
async function time(fn, rows, n) {
  for (let i = 0; i < 100; i++) await fn(rows);
  writes = 0;
  const t0 = process.cpuUsage();
  for (let i = 0; i < n; i++) await fn(rows);
  const c = process.cpuUsage(t0);
  return { cpu: (c.user + c.system) / n, writes: writes / n };
}
console.log(`# ${runtime}, react-dom ${version}, build: ${forceNode ? "node (forced)" : "resolved by the runtime"}`);
for (const [name, fn] of [["direct", direct], ["bridged", bridged]]) {
  const a = await time(fn, 100, 400), b = await time(fn, 1000, 150);
  console.log(`${name.padEnd(8)} writes@1000=${b.writes.toFixed(0).padStart(6)}  cpu@100=${a.cpu.toFixed(0)}us cpu@1000=${b.cpu.toFixed(0)}us  per-extra-row=${((b.cpu - a.cpu) / 900).toFixed(2)}us`);
}
