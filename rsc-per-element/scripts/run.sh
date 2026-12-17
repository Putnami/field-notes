#!/usr/bin/env bash
# usage: run.sh <name> <ctx dir: app-router|pages-router> <port> <rows> <requests> <profile: 0|1> [extra node flags]
# Serves the subject's standalone output on node:24.24.0-alpine pinned to one core (CPU, default 3) with 1 GiB, as the bench pinned condition, warms up with 1500 requests, then measures
# <requests> sequential keep-alive requests to /table/<rows> inside a SIGUSR2 window (prof-hook.cjs). Output in data/.
set -euo pipefail
cd "$(dirname "$0")/.."
name=$1 d=$2 port=$3 rows=$4 n=$5 prof=$6 extra=${7:-}
docker rm -f prof-$name >/dev/null 2>&1 || true
docker run -d --name prof-$name --network host --cpuset-cpus=${CPU:-3} --memory=1g -v $PWD/ctx/$d/.next/standalone:/app -v $PWD/ctx/$d/.next/static:/app/.next/static -v $PWD/scripts:/scripts:ro -v $PWD/data:/prof -w /app \
  -e NODE_ENV=production -e NEXT_TELEMETRY_DISABLED=1 -e PORT=$port -e HOSTNAME=127.0.0.1 -e PROF_NAME=$name -e PROF_CPU=$prof \
  -e NODE_OPTIONS="--require /scripts/prof-hook.cjs" node:24.24.0-alpine@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4 node $extra server.js >/dev/null
for i in $(seq 100); do curl -sf -o /dev/null http://127.0.0.1:$port/table/$rows && break; sleep 0.2; done
node scripts/load.mjs http://127.0.0.1:$port/table/$rows 1500 0 data/$name.html ${CONNS:-1} >/dev/null
docker kill -s USR2 prof-$name >/dev/null; sleep 0.5
node scripts/load.mjs http://127.0.0.1:$port/table/$rows 0 $n "" ${CONNS:-1}
docker kill -s USR2 prof-$name >/dev/null; sleep 3
docker logs prof-$name > data/$name.log 2>&1
docker rm -f prof-$name >/dev/null
python3 -c "import json;d=json.load(open('data/$name.cpu.json'));n=$n;print('$name cpu us/req', round((d['user_us']+d['system_us'])/n), 'gc ms/req', {k:round(v['ms']/n,3) for k,v in d['gc'].items()}, {k:v['count'] for k,v in d['gc'].items()})"
