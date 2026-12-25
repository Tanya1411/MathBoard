#!/usr/bin/env sh
# Noise suppression of the teacher's microphone in lesson recordings. Served from the site, never from a third party.
set -eu
version=0.4.2
out="public/vendor/rnnoise-$version"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT HUP INT TERM
npm pack "@sapphi-red/web-noise-suppressor@$version" --ignore-scripts --silent --pack-destination "$tmp" >/dev/null
tar -xzf "$tmp/sapphi-red-web-noise-suppressor-$version.tgz" -C "$tmp" package/dist/rnnoise/workletProcessor.js package/dist/rnnoise_simd.wasm package/LICENSE
mkdir -p "$out"
cp "$tmp/package/dist/rnnoise/workletProcessor.js" "$out/worklet.js"
cp "$tmp/package/dist/rnnoise_simd.wasm" "$out/rnnoise.wasm"
cat "$tmp/package/LICENSE" scripts/rnnoise.LICENSE > "$out/LICENSE"
test -s "$out/worklet.js" && test -s "$out/rnnoise.wasm"
