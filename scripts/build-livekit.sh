#!/usr/bin/env sh
set -eu
# Run from the repository root. The SDK is built into the site, never loaded
# from a third-party script at runtime. Version intentionally pinned.
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT HUP INT TERM
npm pack livekit-client@2.25.0 --ignore-scripts --pack-destination "$tmp" >/dev/null
mkdir -p public/vendor
tar -xOf "$tmp/livekit-client-2.25.0.tgz" package/dist/livekit-client.umd.min.js > "$tmp/livekit-client.umd.min.js"
test -s "$tmp/livekit-client.umd.min.js"
cp "$tmp/livekit-client.umd.min.js" public/vendor/livekit-client.umd.min.js
# Preserve the SDK's package license in the deployed directory.
tar -xOf "$tmp/livekit-client-2.25.0.tgz" package/LICENSE > public/vendor/livekit-client.LICENSE
node --check public/vendor/livekit-client.umd.min.js
