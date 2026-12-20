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

# Ship the OCR worker dependencies locally. Load the data only for scanned pages.
ocr=public/vendor/ocr-6.0.0
mkdir -p "$ocr"
npm pack tesseract.js-core@6.0.0 --ignore-scripts --silent --pack-destination "$tmp" >/dev/null
tar -xOf "$tmp/tesseract.js-core-6.0.0.tgz" package/tesseract-core-lstm.wasm.js > "$ocr/core.js"
tar -xOf "$tmp/tesseract.js-core-6.0.0.tgz" package/LICENSE > "$ocr/LICENSE"
for lang in ukr eng; do
  npm pack "@tesseract.js-data/$lang@1.0.0" --ignore-scripts --silent --pack-destination "$tmp" >/dev/null
  archive="$tmp/tesseract.js-data-$lang-1.0.0.tgz"
  tar -xOf "$archive" "package/4.0.0_best_int/$lang.traineddata.gz" > "$tmp/$lang.gz"
  gzip -dc "$tmp/$lang.gz" > "$ocr/$lang.traineddata"
  tar -xOf "$archive" package/package.json > "$ocr/$lang-package.json"
  test -s "$ocr/$lang.traineddata"
done
test -s "$ocr/core.js"

sh scripts/build-files.sh
