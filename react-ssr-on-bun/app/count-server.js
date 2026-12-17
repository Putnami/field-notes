// server.js with res.write/res.end counted per response; the count is logged as "WRITES <path> <n> <bytes>".
import http from "node:http";
const proto = http.ServerResponse.prototype;
const w = proto.write, e = proto.end;
proto.write = function (c, ...a) { this.__n = (this.__n || 0) + 1; this.__b = (this.__b || 0) + (c?.length || 0); return w.call(this, c, ...a); };
proto.end = function (c, ...a) { if (c && typeof c !== "function") { this.__n = (this.__n || 0) + 1; this.__b = (this.__b || 0) + (c.length || 0); } console.log(`WRITES ${this.req?.url} ${this.__n || 0} ${this.__b || 0}`); return e.call(this, c, ...a); };
await import("./server.js");
