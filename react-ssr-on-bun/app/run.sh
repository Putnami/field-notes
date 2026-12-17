#!/bin/sh
# Builds the React Router subject of Putnami/bench three times (default entry, fix A, fix B), for Bun and Node.js,
# then measures CPU per request on /table/100 and /table/1000 in alternating repetitions.
# Each server is pinned to core 2 (SERVER_CPU) and the load generator to core 1 (LOAD_CPU).
# Needs git, docker, python3 and taskset.
set -eu
cd "$(dirname "$0")"
BENCH_COMMIT=73f1e7223f533ca895a81cfcb345870343fa8804
SERVER_CPU=${SERVER_CPU:-2} LOAD_CPU=${LOAD_CPU:-1} REPS=${REPS:-5}
[ -d work/bench ] || git clone https://github.com/Putnami/bench work/bench
git -C work/bench checkout -q $BENCH_COMMIT
for v in default a b; do
  rm -rf work/$v && cp -r work/bench/web/subjects/react-router/render work/$v
  case $v in
    a) cp entries/a-buffered.entry.server.tsx work/a/app/entry.server.tsx ;;
    b) cp entries/b-readable-stream.entry.server.tsx work/b/app/entry.server.tsx ;;
  esac
  docker build -q --target minimal-bun -t rrfix-$v-minimal-bun work/$v
  docker build -q --target minimal -t rrfix-$v-minimal work/$v
done
for rep in $(seq $REPS); do
  for v in "default-minimal-bun bun" "a-minimal-bun bun" "b-minimal-bun bun" "default-minimal node" "a-minimal node" "b-minimal node"; do
    set -- $v
    cid=$(docker run -d --rm --cpuset-cpus=$SERVER_CPU -p 127.0.0.1:18100:8080 rrfix-$1 $2 server.js); sleep 2
    for p in /table/100 /table/1000; do
      echo "rep=$rep $1 $(taskset -c $LOAD_CPU python3 -I load.py 18100 $p 200 600 $cid)"
    done
    docker stop $cid >/dev/null
  done
done
