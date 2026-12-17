#!/usr/bin/env python3
"""One keep-alive connection, sequential requests. Reports CPU usec per request from a container's cgroup.
usage: load.py <port> <path> <warmup> <n> [container-id]"""
import http.client, sys, time, os, glob
port, path, warm, n = int(sys.argv[1]), sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
cid = sys.argv[5] if len(sys.argv) > 5 else None
def cpu():
    if not cid: return 0
    v1 = f"/sys/fs/cgroup/cpuacct/docker/{cid}/cpuacct.usage"
    if os.path.exists(v1): return int(open(v1).read()) // 1000
    for p in glob.glob(f"/sys/fs/cgroup/**/*{cid}*/cpu.stat", recursive=True):
        for l in open(p):
            if l.startswith("usage_usec"): return int(l.split()[1])
    return 0
c = http.client.HTTPConnection("127.0.0.1", port)
def go(k):
    size = 0
    for _ in range(k):
        c.request("GET", path); r = c.getresponse(); b = r.read(); size = len(b)
        assert r.status == 200, r.status
    return size
go(warm); time.sleep(0.5)
c0, t0 = cpu(), time.time(); size = go(n); dt = time.time() - t0; time.sleep(0.3); c1 = cpu()
print(f"{path} n={n} body={size}B wall/req={dt/n*1e6:.0f}us cpu/req={(c1-c0)/n:.0f}us")
