#!/usr/bin/env sh
set -eu
# Cloudflare Pages build command for the dedicated preview project only.
# Validate both non-secret hosts and the separate test OAuth client before building or using a room endpoint.
node scripts/livekit-preview-config.mjs --site
sh scripts/build-livekit.sh
