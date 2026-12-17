// usage: node analyze.mjs <profile.cpuprofile> <subject ctx dir> [requests] [topN]
// Self and inclusive CPU time of a V8 .cpuprofile, with minified frames mapped back through the
// build's source maps to their original file and function, aggregated by function and by module bucket.
import fs from "node:fs";
import path from "node:path";
import { SourceMap } from "node:module";

const [file, ctx, reqArg, topArg] = process.argv.slice(2);
const requests = +(reqArg || 1), top = +(topArg || 30);
const prof = JSON.parse(fs.readFileSync(file, "utf8"));
const nodes = new Map(prof.nodes.map((n) => [n.id, n]));
const parent = new Map();
for (const n of prof.nodes) for (const c of n.children || []) parent.set(c, n.id);

// --- source maps
const maps = new Map();
function localPath(url) {
  if (!url.startsWith("file:///app/")) return null;
  const rel = url.slice("file:///app/".length);
  for (const p of [path.join(ctx, rel), path.join(ctx, ".next/standalone", rel)]) if (fs.existsSync(p)) return p;
  return null;
}
function mapFor(url) {
  if (maps.has(url)) return maps.get(url);
  let m = null;
  const p = localPath(url);
  if (p && fs.existsSync(p + ".map")) {
    try {
      const payload = JSON.parse(fs.readFileSync(p + ".map", "utf8"));
      m = { sm: new SourceMap(payload), contents: collectContents(payload) };
    } catch (e) { m = null; }
  }
  maps.set(url, m);
  return m;
}
function collectContents(payload) {
  const out = new Map();
  const add = (mp) => (mp.sources || []).forEach((s, i) => mp.sourcesContent && mp.sourcesContent[i] != null && out.set(s, mp.sourcesContent[i]));
  if (payload.sections) payload.sections.forEach((s) => s.map && add(s.map)); else add(payload);
  return out;
}
const nameCache = new Map();
function resolve(cf) {
  const key = `${cf.url}:${cf.lineNumber}:${cf.columnNumber}:${cf.functionName}`;
  if (nameCache.has(key)) return nameCache.get(key);
  let r = { src: cf.url || "(native)", fn: cf.functionName || "(anonymous)" };
  const m = cf.url && cf.lineNumber >= 0 ? mapFor(cf.url) : null;
  if (m) {
    const e = m.sm.findEntry(cf.lineNumber, cf.columnNumber);
    if (e && e.originalSource) {
      let fn = e.name || null;
      const text = m.contents.get(e.originalSource);
      if (text) {
        const line = text.split("\n")[e.originalLine] || "";
        const before = line.slice(0, e.originalColumn + 1), after = line.slice(e.originalColumn);
        const mm = after.match(/^(?:async\s+)?function\s*\*?\s*([\w$]+)/) || before.match(/([\w$]+)\s*(?:=|:)\s*(?:async\s*)?(?:function\b[^(]*)?\(?[^()]*$/) || line.match(/function\s+([\w$]+)/) || line.match(/([\w$.]+)\s*[=:]\s*(?:async\s*)?(?:function|\()/);
        if (!fn && mm) fn = mm[1];
        r = { src: e.originalSource, fn: (fn || "(anonymous)") + `@${e.originalLine + 1}` };
      } else r = { src: e.originalSource, fn: (fn || cf.functionName || "(anonymous)") + `@${e.originalLine + 1}` };
    }
  }
  r.bucket = bucket(r.src, r.fn);
  nameCache.set(key, r);
  return r;
}
function bucket(src, fn) {
  if (/^\((garbage collector|idle|program|root)\)/.test(fn)) return fn.replace(/@.*/, "");
  if (/react-server-dom-[a-z]+-server|ReactFlightServer|react-server-dom-[a-z]+\/server/.test(src)) return "react Flight server (RSC payload serialization)";
  if (/react-server-dom-[a-z]+-client|ReactFlightClient/.test(src)) return "react Flight client (payload decoding, SSR layer)";
  if (/react-dom-server|react-dom\/server|ReactFizz/.test(src)) return "react-dom/server (Fizz, HTML render)";
  if (/react\/cjs\/react(-jsx-runtime)?\.(production|react-server)|react-jsx-runtime|\/react\.production|react\.react-server/.test(src)) return "react core (elements, jsx)";
  if (/InlineFlight|InlinedData|pullFlightData|htmlEscape|escapeJson/i.test(fn)) return "next: inline RSC payload into HTML";
  if (/stream-utils|use-flight-response|flight-data|app-render|encoded-tags|htmlescape|html-escape/.test(src)) return "next app-render & stream-utils";
  if (/next\/(dist|src)|webpack:\/\/next|\[project\]\/node_modules\/next|next-server/.test(src)) return "next (other)";
  if (/^node:internal\/(encoding)|^node:buffer|^node:internal\/buffer/.test(src) || /^(encodeInto|encodeUtf8String|writeUtf8String|utf8Write|toString)$/.test(fn.replace(/@.*/, ""))) return "node text encoding & buffers";
  if (/streams|webstreams|stream_base|_http|net|node:events|timers|async_hooks|node:internal/.test(src)) return "node streams, http, events";
  if (/\[project\]\/app\/|\/app\/table|page\.tsx/.test(src)) return "page code";
  if (src === "(native)") return "native/builtin: " + fn;
  return "other: " + src.split("/").slice(-2).join("/");
}

// --- aggregate
const selfFn = new Map(), selfBucket = new Map(), inclFn = new Map(), inclBucket = new Map();
const add = (m, k, v) => m.set(k, (m.get(k) || 0) + v);
let total = 0;
const ids = prof.samples, dts = prof.timeDeltas;
for (let i = 0; i < ids.length; i++) {
  const dt = dts[i + 1] ?? 0; // time from this sample to the next is spent in this sample
  if (dt <= 0) continue;
  total += dt;
  let id = ids[i];
  const leaf = resolve(nodes.get(id).callFrame);
  add(selfFn, `${leaf.fn} [${leaf.src.split("/").slice(-1)[0]}]`, dt);
  add(selfBucket, leaf.bucket, dt);
  const seenF = new Set(), seenB = new Set();
  while (id != null) {
    const r = resolve(nodes.get(id).callFrame);
    const k = `${r.fn} [${r.src.split("/").slice(-1)[0]}]`;
    if (!seenF.has(k)) { seenF.add(k); add(inclFn, k, dt); }
    if (!seenB.has(r.bucket)) { seenB.add(r.bucket); add(inclBucket, r.bucket, dt); }
    id = parent.get(id);
  }
}
const busy = total - (selfBucket.get("(idle)") || 0);
const fmt = (m, n, denom) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n)
  .map(([k, v]) => `${(v / denom * 100).toFixed(1).padStart(5)}%  ${(v / requests).toFixed(0).padStart(6)} us/req  ${k}`).join("\n");
console.log(`# ${path.basename(file)}: ${(total / 1e6).toFixed(2)} s sampled, ${(busy / 1e6).toFixed(2)} s busy (non-idle), ${requests} requests, ${(busy / requests).toFixed(0)} us busy/req. Percentages of busy time.`);
selfBucket.delete("(idle)"); inclBucket.delete("(idle)"); for (const m of [selfFn, inclFn]) for (const k of [...m.keys()]) if (k.startsWith("(idle)")) m.delete(k);
console.log("\n## Self time by bucket\n" + fmt(selfBucket, 40, busy));
console.log("\n## Inclusive time by bucket (a bucket counts once per sample)\n" + fmt(inclBucket, 40, busy));
console.log(`\n## Self time, top ${top} functions\n` + fmt(selfFn, top, busy));
console.log(`\n## Inclusive time, top ${top} functions\n` + fmt(inclFn, top, busy));
if (process.env.JSON_OUT) fs.writeFileSync(process.env.JSON_OUT, JSON.stringify({ requests, busy_us_per_req: busy / requests,
  self_bucket_us_per_req: Object.fromEntries([...selfBucket].map(([k, v]) => [k, v / requests])),
  self_fn_us_per_req: Object.fromEntries([...selfFn].map(([k, v]) => [k, v / requests])) }));
