#!/usr/bin/env sh
# Noise suppression of the teacher's microphone in lesson recordings. Served from the site, never from a third party.
set -eu
version=0.4.2
out="public/vendor/noise-$version"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT HUP INT TERM
npm pack "@sapphi-red/web-noise-suppressor@$version" --ignore-scripts --silent --pack-destination "$tmp" >/dev/null
tar -xzf "$tmp/sapphi-red-web-noise-suppressor-$version.tgz" -C "$tmp" package/dist/gtcrn/workletProcessor.js package/dist/gtcrn.wasm package/dist/rnnoise/workletProcessor.js package/dist/rnnoise_simd.wasm package/LICENSE
mkdir -p "$out"
cp "$tmp/package/dist/rnnoise/workletProcessor.js" "$out/rnnoise.js"
cp "$tmp/package/dist/rnnoise_simd.wasm" "$out/rnnoise.wasm"
cp "$tmp/package/dist/gtcrn/workletProcessor.js" "$out/gtcrn.js"
cp "$tmp/package/dist/gtcrn.wasm" "$out/gtcrn.wasm"
cat "$tmp/package/LICENSE" scripts/noise.LICENSE > "$out/LICENSE"
test -s "$out/gtcrn.js" && test -s "$out/gtcrn.wasm" && test -s "$out/rnnoise.js" && test -s "$out/rnnoise.wasm"
