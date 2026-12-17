// usage: node load.mjs <url> <warmup> <n> [outBodyFile] [connections=1]
// Closed-loop keep-alive load: <connections> clients, each sending its next request when the previous answer ends.
import http from "node:http";
import fs from "node:fs";
const [url, warm, n, out, conns] = [process.argv[2], +process.argv[3], +process.argv[4], process.argv[5], +(process.argv[6] || 1)];
const agent = new http.Agent({ keepAlive: true, maxSockets: conns });
const get = () => new Promise((res, rej) => {
  http.get(url, { agent }, (r) => { const c = []; r.on("data", (d) => c.push(d)); r.on("end", () => res({ status: r.statusCode, body: Buffer.concat(c) })); }).on("error", rej);
});
async function drive(total) {
  let left = total, last;
  await Promise.all(Array.from({ length: conns }, async () => {
    while (left-- > 0) { last = await get(); if (last.status !== 200) throw new Error("status " + last.status); }
  }));
  return last;
}
let last = await drive(warm);
const t0 = process.hrtime.bigint();
last = (await drive(n)) || last;
const ms = Number(process.hrtime.bigint() - t0) / 1e6;
if (out && last) fs.writeFileSync(out, last.body);
console.log(JSON.stringify({ url, n, conns, ms, rps: n / ms * 1000, bytes: last ? last.body.length : 0 }));
agent.destroy();
