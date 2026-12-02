#!/bin/sh
set -eu
umask 077
mkdir -p backups
target="backups/ncore-$(date -u +%Y%m%dT%H%M%SZ).sql"
npx wrangler d1 export nocoreapi --remote --output "$target"
test -s "$target"
printf 'Backup created: %s\n' "$target"
