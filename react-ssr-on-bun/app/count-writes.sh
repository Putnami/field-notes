#!/bin/sh
# usage: count-writes.sh <image> <bun|node>  — after run.sh has built the images.
# Serves the image with res.write and res.end counted, requests each page once, and prints the write counts.
set -eu
cd "$(dirname "$0")"
cid=$(docker run -d --rm -p 127.0.0.1:18101:8080 -v "$PWD/count-server.js:/app/count-server.js:ro" "$1" "$2" count-server.js); sleep 2
for p in /table/100 /table/1000 /stream /; do curl -s -o /dev/null "http://127.0.0.1:18101$p"; done
docker logs "$cid" 2>&1 | grep WRITES
docker stop "$cid" >/dev/null
