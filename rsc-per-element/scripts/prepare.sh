#!/usr/bin/env bash
# Builds the three servers under ctx/: the Next.js App Router and Pages Router subjects of Putnami/bench at a pinned commit,
# and the App Router with the variant of /table/[rows] (variant/). Profile minimal: ETag, X-Powered-By and compression off.
# Needs git and docker.
set -euo pipefail
cd "$(dirname "$0")/.."
BENCH_COMMIT=73f1e7223f533ca895a81cfcb345870343fa8804
IMG=node:24.24.0-alpine@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4
[ -d work/bench ] || git clone https://github.com/Putnami/bench work/bench
git -C work/bench checkout -q $BENCH_COMMIT
rm -rf ctx && mkdir -p ctx data
cp -r work/bench/web/subjects/next/render ctx/app-router
cp -r work/bench/web/subjects/next-pages/render ctx/pages-router
cp -r work/bench/web/subjects/next/render ctx/client-table
cp variant/app/table/\[rows\]/* ctx/client-table/app/table/\[rows\]/
for d in app-router pages-router client-table; do
  docker run --rm -v "$PWD/ctx/$d:/app" -w /app -e PROFILE=minimal -e NEXT_TELEMETRY_DISABLED=1 $IMG sh -c "npm ci && npm run build"
done
