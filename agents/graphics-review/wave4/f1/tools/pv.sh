#!/bin/sh
# f1: preview composites on several flat grounds: pv.sh <pack> <out.png> <scale> <spec...>   (spec as extract.mjs: id or a+b@x,y)
P=$1; OUT=$2; SC=$3; shift 3
T=$(dirname "$0"); TMP=$(mktemp -d)
n=0; for bg in '#043556' '#0d2236' '#dde2dc' '#c9cfd3' '#c49a62' '#2a2a30'; do
  node "$T/extract.mjs" "$P" --out "$TMP/$n.png" --bg "$bg" --scale "$SC" --cols 99 "$@" >/dev/null; n=$((n+1)); done
node "$T/montage.mjs" --out "$OUT" --cols 1 "$TMP"/0.png "$TMP"/1.png "$TMP"/2.png "$TMP"/3.png "$TMP"/4.png "$TMP"/5.png
rm -rf "$TMP"
