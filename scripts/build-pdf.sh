#!/usr/bin/env sh
# Both the UI and its worker must use the same bundled PDF.js version.
set -eu
version=4.10.38
out="public/vendor/pdfjs-$version"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT HUP INT TERM
npm pack "pdfjs-dist@$version" --ignore-scripts --silent --pack-destination "$tmp" >/dev/null
tar -xzf "$tmp/pdfjs-dist-$version.tgz" -C "$tmp" package/legacy/build/pdf.min.mjs package/legacy/build/pdf.worker.min.mjs package/cmaps package/standard_fonts package/LICENSE
mkdir -p "$out"
# Use .js for hosts that serve .mjs as a generic binary response.
cp "$tmp/package/legacy/build/pdf.min.mjs" "$out/pdf.js"
cp "$tmp/package/legacy/build/pdf.worker.min.mjs" "$out/pdf.worker.js"
cp -R "$tmp/package/cmaps" "$tmp/package/standard_fonts" "$tmp/package/LICENSE" "$out/"
test -s "$out/pdf.js" && test -s "$out/pdf.worker.js"
