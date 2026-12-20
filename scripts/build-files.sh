#!/usr/bin/env sh
# Optional readers are hosted on MathBoard and fetched only for their file types.
set -eu
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT HUP INT TERM
out=public/vendor/lesson-files-v1
mkdir -p "$out"
npm pack officeparser@8.9.1 --ignore-scripts --silent --pack-destination "$tmp" >/dev/null
tar -xOf "$tmp/officeparser-8.9.1.tgz" package/dist/officeparser.browser.slim.mjs > "$out/office.js"
tar -xOf "$tmp/officeparser-8.9.1.tgz" package/LICENSE > "$out/office-LICENSE.txt"
npm pack heic-to@1.2.1 --ignore-scripts --silent --pack-destination "$tmp" >/dev/null
tar -xOf "$tmp/heic-to-1.2.1.tgz" package/dist/csp/heic-to.js > "$out/heic.js"
tar -xOf "$tmp/heic-to-1.2.1.tgz" package/package.json > "$out/heic-package.json"
cp "$tmp/heic-to-1.2.1.tgz" "$out/"
cp scripts/heic-NOTICE.txt "$out/"
test -s "$out/office.js" && test -s "$out/heic.js"

# Build separate, same-origin readers. No classroom file is sent to a converter.
unpack_reader(){
  src="$1" folder="$2"
  pkg=$(npm pack "$src" --ignore-scripts --silent --pack-destination "$tmp")
  mkdir -p "$tmp/$folder"
  tar -xzf "$tmp/$pkg" -C "$tmp/$folder" --strip-components=1
  cp "$tmp/$folder/LICENSE" "$out/${folder##*/}-LICENSE.txt"
}
(
unpack_reader reamkit@1.38.0 ream
unpack_reader fflate@0.8.2 node_modules/fflate
# Only bundle the two binary parsers, without font services, renderers or writers.
cat >"$tmp/legacy.mjs" <<'READERS'
export {extractDocContent} from './ream/dist/esm/word/doc/doc-text.js';
export {extractPptContent} from './ream/dist/esm/pptx/ppt/ppt-text.js';
READERS
npm install --prefix "$tmp/tools" --no-save --ignore-scripts --no-fund --no-audit --silent esbuild@0.28.2
"$tmp/tools/node_modules/.bin/esbuild" "$tmp/legacy.mjs" --bundle --minify --format=iife --target=es2020 --global-name=Legacy --outfile="$out/legacy.js"
) &
legacy_pid=$!
(
unpack_reader @e965/xlsx@0.20.3 sheet
cp "$tmp/sheet/dist/xlsx.full.min.js" "$out/sheet.js"
unpack_reader utif2@4.1.0 tiff
unpack_reader pako@1.0.11 pako
cat "$tmp/pako/dist/pako_inflate.min.js" "$tmp/tiff/UTIF.js" > "$out/tiff.js"
) &
sheet_pid=$!
(
unpack_reader djvu-rs@0.46.0 djvu
cp "$tmp/djvu/THIRD_PARTY_NOTICES" "$out/djvu-NOTICES.txt"
cp "$tmp/djvu/scalar/djvu_rs.js" "$tmp/djvu/scalar/djvu_rs_bg.wasm" "$out/"
unpack_reader ag-psd@34.2.8 psd
cp "$tmp/psd/dist/bundle.js" "$out/psd.js"
unpack_reader pako@2.1.0 pako2
unpack_reader base64-js@1.5.1 base64
) &
image_pid=$!
wait "$legacy_pid"
wait "$sheet_pid"
wait "$image_pid"
for name in sheet.js tiff.js djvu_rs.js djvu_rs_bg.wasm psd.js legacy.js; do test -s "$out/$name"; done
