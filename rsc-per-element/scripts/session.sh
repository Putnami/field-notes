#!/usr/bin/env bash
# Alternating repetitions: for each rep, each subject at 100 then 1000 rows, no CPU profiler, core 3.
set -uo pipefail
cd "$(dirname "$0")/.."
export CPU=3
for rep in 1 2 3; do
  for s in app:app-router:3311 client:client-table:3312 pages:pages-router:3313; do
    IFS=: read name d port <<<"$s"
    bash scripts/run.sh $name-r$rep-100 $d $port 100 3000 0
    bash scripts/run.sh $name-r$rep-1000 $d $port 1000 2000 0
  done
done
