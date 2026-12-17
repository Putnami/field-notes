// Preloaded into the server (NODE_OPTIONS=--require). The first SIGUSR2 opens a measurement window, the second closes it
// and writes $PROF_DIR/$PROF_NAME.cpu.json: process CPU time, wall time and main-thread GC pauses by kind, in the window.
// With PROF_CPU=1 the window also runs the V8 CPU profiler (sampling every PROF_INTERVAL_US, default 250 us) and writes $PROF_NAME.cpuprofile.
const inspector = require("node:inspector");
const fs = require("node:fs");
const path = require("node:path");
const { PerformanceObserver, constants } = require("node:perf_hooks");
const dir = process.env.PROF_DIR || "/prof", name = process.env.PROF_NAME || "server", cpuProf = process.env.PROF_CPU === "1";
const kinds = { [constants.NODE_PERFORMANCE_GC_MAJOR]: "major", [constants.NODE_PERFORMANCE_GC_MINOR]: "minor", [constants.NODE_PERFORMANCE_GC_INCREMENTAL]: "incremental", [constants.NODE_PERFORMANCE_GC_WEAKCB]: "weakcb" };
let gc = null;
new PerformanceObserver((list) => { if (!gc) return; for (const e of list.getEntries()) { const k = kinds[e.detail?.kind ?? e.kind] || "other"; gc[k] = gc[k] || { count: 0, ms: 0 }; gc[k].count++; gc[k].ms += e.duration; } }).observe({ entryTypes: ["gc"] });
const s = new inspector.Session(); s.connect();
let on = false, cpu0, t0;
const begin = () => { gc = {}; cpu0 = process.cpuUsage(); t0 = process.hrtime.bigint(); };
process.on("SIGUSR2", () => {
  if (!on) {
    on = true;
    if (!cpuProf) return begin();
    s.post("Profiler.enable", () => s.post("Profiler.setSamplingInterval", { interval: +(process.env.PROF_INTERVAL_US || 250) }, () => s.post("Profiler.start", begin)));
  } else {
    on = false;
    const cpu = process.cpuUsage(cpu0), wall = Number(process.hrtime.bigint() - t0) / 1e3;
    const write = () => fs.writeFileSync(path.join(dir, name + ".cpu.json"), JSON.stringify({ user_us: cpu.user, system_us: cpu.system, wall_us: wall, gc }));
    if (!cpuProf) return write();
    s.post("Profiler.stop", (err, { profile }) => { fs.writeFileSync(path.join(dir, name + ".cpuprofile"), JSON.stringify(profile)); write(); });
  }
});
