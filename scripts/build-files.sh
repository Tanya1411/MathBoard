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
