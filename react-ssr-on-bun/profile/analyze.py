#!/usr/bin/env python3
"""Self and inclusive time by function and by package from a .cpuprofile (Chrome format; Node and Bun).
usage: analyze.py <file.cpuprofile> [top]"""
import json, sys, re, collections
prof = json.load(open(sys.argv[1])); top = int(sys.argv[2]) if len(sys.argv) > 2 else 25
nodes = {n["id"]: n for n in prof["nodes"]}
parent = {}
for n in prof["nodes"]:
    for c in n.get("children", []): parent[c] = n["id"]
# time per sample from timeDeltas
self_t = collections.Counter()
samples, deltas = prof["samples"], prof["timeDeltas"]
for i, s in enumerate(samples):
    d = deltas[i + 1] if i + 1 < len(deltas) else 0
    self_t[s] += max(d, 0)
total = sum(self_t.values())

def pkg(cf):
    url, fn = cf.get("url", ""), cf["functionName"]
    if fn in ("(garbage collector)",): return "GC"
    if fn in ("(idle)", "(program)", "(root)"): return fn
    m = re.search(r"node_modules/((?:@[^/]+/)?[^/]+)", url)
    if m:
        p = m.group(1)
        if p == "react-router" and "turbo-stream" in url: return "react-router/turbo-stream"
        if p == "react-dom": return "react-dom/server"
        return p
    if "/app/build/" in url: return "app build (routes, entry.server)"
    if url.startswith("node:") or url.startswith("internal:") or "node:internal" in url:
        if "stream" in url: return "runtime: node streams"
        if "http" in url: return "runtime: node http"
        return "runtime: other js (" + url.split("/")[0][:30] + ")"
    if url == "" or url == "[native code]":
        if re.search(r"stream|enqueue|read|write|pipe|Readable|Writable", fn, re.I): return "native: streams/io"
        return "native: other"
    return "other: " + url[:40]

def label(n):
    cf = n["callFrame"]; url = cf.get("url", "").replace("file:///app/", "").replace("/app/", "")
    return f'{cf["functionName"] or "(anon)"} {url}:{cf.get("lineNumber", -1) + 1}'

by_pkg = collections.Counter(); by_fn = collections.Counter()
for nid, t in self_t.items():
    n = nodes[nid]; by_pkg[pkg(n["callFrame"])] += t; by_fn[label(n)] += t
# inclusive by function label (count each sample once per label on its stack)
incl = collections.Counter(); incl_pkg = collections.Counter()
for nid, t in self_t.items():
    seen, seenp, x = set(), set(), nid
    while x is not None:
        n = nodes[x]; l = label(n); p = pkg(n["callFrame"])
        if l not in seen: seen.add(l); incl[l] += t
        if p not in seenp: seenp.add(p); incl_pkg[p] += t
        x = parent.get(x)
busy = total - by_pkg["(idle)"]
print(f"# {sys.argv[1]}\ntotal {total/1e6:.2f}s, busy (non-idle) {busy/1e6:.2f}s\n")
print("## Self time by package (% of busy)")
for p, t in by_pkg.most_common():
    if p == "(idle)": continue
    print(f"{100*t/busy:6.1f}%  self  {100*incl_pkg[p]/busy:6.1f}% incl  {p}")
print(f"\n## Top {top} functions by self time (% of busy)")
for l, t in by_fn.most_common(top + 1):
    if l.startswith("(idle)"): continue
    print(f"{100*t/busy:6.1f}%  {l}")
pat = sys.argv[3] if len(sys.argv) > 3 else None
print(f"\n## Inclusive time of selected functions (% of busy)")
for l, t in sorted(incl.items(), key=lambda kv: -kv[1]):
    if re.search(r"writeReadableStreamToWritable|createReadableStreamFromReadable|renderToPipeableStream|^(flushCompletedQueues|performWork|renderNodeDestructive|retryNode|writeChunk|stringify|encode|flatten|partsForObj|handleDocumentRequest|loader|requestHandler|createRequestHandler|handleRequest|StreamTransfer|startFlowing|flushSegment|flushSubtree)\b|turbo-stream|_http_server|(^| )write |enqueue", l):
        if 100 * t / busy >= 1.0: print(f"{100*t/busy:6.1f}%  {l}")
