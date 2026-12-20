#!/usr/bin/env sh
set -eu
# Run from the repository root. The SDK is built into the site, never loaded
# from a third-party script at runtime. Version intentionally pinned.
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT HUP INT TERM
npm pack livekit-client@2.25.0 --ignore-scripts --silent --pack-destination "$tmp" >/dev/null
mkdir -p public/vendor
tar -xOf "$tmp/livekit-client-2.25.0.tgz" package/dist/livekit-client.umd.js > "$tmp/livekit-client.umd.js"
test -s "$tmp/livekit-client.umd.js"
cp "$tmp/livekit-client.umd.js" public/vendor/livekit-client.umd.js
# Preserve the SDK's package license in the deployed directory.
tar -xOf "$tmp/livekit-client-2.25.0.tgz" package/LICENSE > public/vendor/livekit-client.LICENSE
node --check public/vendor/livekit-client.umd.js
sh scripts/build-pdf.sh
# Use the branch's own Worker for the stable preview URL only.
if [ "${WORKERS_CI_BRANCH:-}" = "test/livekit-cloud-build" ]; then
  node --input-type=module -e 'import {buildPreview} from "./scripts/board-preview.mjs"; buildPreview(process.env.WORKERS_CI_BRANCH, new URL("./public/",import.meta.url));'
fi
