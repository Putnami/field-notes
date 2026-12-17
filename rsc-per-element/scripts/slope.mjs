// usage: node slope.mjs <small.json> <large.json> <rows small> <rows large> [topN]
// Per-row cost of each bucket and function: (us/req at the large page - us/req at the small page) / (row difference).
import fs from "node:fs";
const [a, b, ra, rb, topArg] = process.argv.slice(2);
const A = JSON.parse(fs.readFileSync(a)), B = JSON.parse(fs.readFileSync(b)), dr = rb - ra, top = +(topArg || 20);
const slope = (ka) => { const keys = new Set([...Object.keys(A[ka]), ...Object.keys(B[ka])]);
  return [...keys].map((k) => [k, ((B[ka][k] || 0) - (A[ka][k] || 0)) / dr]).sort((x, y) => y[1] - x[1]); };
const total = (B.busy_us_per_req - A.busy_us_per_req) / dr;
console.log(`busy CPU on the main thread: ${A.busy_us_per_req.toFixed(0)} -> ${B.busy_us_per_req.toFixed(0)} us/req, ${total.toFixed(2)} us per row`);
for (const [ka, n] of [["self_bucket_us_per_req", 15], ["self_fn_us_per_req", top]]) {
  console.log(`\n## ${ka.replace("_us_per_req", "")}: us per row (share of the per-row cost)`);
  for (const [k, v] of slope(ka).slice(0, n)) console.log(`${v.toFixed(2).padStart(7)}  ${(v / total * 100).toFixed(1).padStart(5)}%  ${k}`);
}
