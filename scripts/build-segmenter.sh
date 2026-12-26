#!/usr/bin/env sh
# Finds the person in the picture of the camera, for the background in video lessons. Runs on the user's own device
# and is served from the site, never from a third party. The version is pinned: later ones are larger.
set -eu
version=0.10.14
out="public/vendor/segmenter-$version"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT HUP INT TERM
npm pack "@mediapipe/tasks-vision@$version" --ignore-scripts --silent --pack-destination "$tmp" >/dev/null
tar -xzf "$tmp/mediapipe-tasks-vision-$version.tgz" -C "$tmp" package/vision_bundle.cjs package/wasm/vision_wasm_internal.js package/wasm/vision_wasm_internal.wasm
mkdir -p "$out"
cp "$tmp/package/vision_bundle.cjs" "$out/vision.js"
cp "$tmp/package/wasm/vision_wasm_internal.js" "$out/engine.js"
cp "$tmp/package/wasm/vision_wasm_internal.wasm" "$out/engine.wasm"
cp scripts/segmenter.LICENSE "$out/LICENSE"
test -s "$out/vision.js" && test -s "$out/engine.js" && test -s "$out/engine.wasm"
