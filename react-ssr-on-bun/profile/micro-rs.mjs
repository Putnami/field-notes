// renderToReadableStream of the /table/:rows tree, consumed three ways; counts chunks and CPU per op.
// usage: <node|bun> micro-rs.mjs [dom=auto|node]   run from /app (the subject's node_modules)
import { createRequire } from "node:module";
const require = createRequire("/app/package.json");
const React = require("react");
const domArg = (process.argv.find((a) => a.startsWith("dom=")) || "dom=auto").slice(4);
const domPath = domArg === "node" ? "/app/node_modules/react-dom/cjs/react-dom-server.node.production.js" : "react-dom/server";
const { renderToReadableStream } = require(domPath);
const h = React.createElement;
const isBun = typeof Bun !== "undefined";
const runtime = isBun ? `bun ${Bun.version}` : `node ${process.version}`;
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
const render = (rows) => renderToReadableStream(h(Table, { d: data(rows) }));
async function viaReader(rows) {
  const r = (await render(rows)).getReader();
  for (;;) { const { done, value } = await r.read(); if (done) break; chunks++; bytes += value.byteLength ?? value.length; }
}
async function viaResponse(rows) { const t = await new Response(await render(rows)).text(); chunks++; bytes += t.length; }
let server, port;
async function viaServe(rows) { const t = await (await fetch(`http://127.0.0.1:${port}/${rows}`)).text(); bytes += t.length; }
async function time(fn, rows, n) {
  for (let i = 0; i < 200; i++) await fn(rows);
  chunks = bytes = 0;
  const t0 = process.cpuUsage();
  for (let i = 0; i < n; i++) await fn(rows);
  const c = process.cpuUsage(t0);
  return { cpu: (c.user + c.system) / n, chunks: chunks / n, bytes: bytes / n };
}
const modes = [["reader.read()", viaReader], ["Response.text()", viaResponse]];
if (isBun) {
  // Bun.serve returning the stream; client and server in the same process, so CPU includes fetch's side.
  server = Bun.serve({ port: 0, async fetch(req) { return new Response(await render(Number(new URL(req.url).pathname.slice(1)))); } });
  port = server.port;
  modes.push(["Bun.serve+fetch", viaServe]);
}
console.log(`# ${runtime}, react-dom/server build: ${domArg === "node" ? "node (forced)" : "resolved by the runtime"}`);
console.log("consumer          rows  cpu/op(us)  chunks/op  us/extra-row(cpu)");
for (const [name, fn] of modes) {
  const a = await time(fn, 100, 1000), b = await time(fn, 1000, 400);
  for (const [rows, r] of [[100, a], [1000, b]])
    console.log(`${name.padEnd(17)} ${String(rows).padStart(4)} ${r.cpu.toFixed(0).padStart(11)} ${r.chunks.toFixed(0).padStart(10)}` + (rows === 1000 ? `  ${((b.cpu - a.cpu) / 900).toFixed(2)}` : ""));
}
server?.stop(true);
