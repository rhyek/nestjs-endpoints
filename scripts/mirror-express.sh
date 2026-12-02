#!/bin/bash
# Copies test-app-express's sources and specs into another adapter's test app, which keeps only
# its own `create-app.ts`: ./scripts/mirror-express.sh fastify
#
# `test-app-express` is the canonical app: it owns every endpoint fixture and spec. `--delete`
# keeps the mirrors exact. Without it rsync only ever adds, so a file deleted or renamed in the
# canonical app lingers in the other apps and fails their `typecheck` long after the change that
# orphaned it.
set -e
root=$(realpath "$(dirname "$0")/..")
app="$root/packages/test/test-app-$1"
rsync -ar --delete "$root/packages/test/test-app-express/src/" "$app/src/" --exclude=.gitkeep
rsync -ar --delete "$root/packages/test/test-app-express/test/" "$app/test/" --exclude=create-app.ts
