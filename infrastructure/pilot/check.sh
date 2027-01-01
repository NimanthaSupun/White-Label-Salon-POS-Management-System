#!/usr/bin/env bash
# Local rehearsal only. The verification scripts provision disposable databases.
set -euo pipefail
cd "$(dirname "$0")/../.."
pnpm audit --prod
pnpm --dir apps/api exec prisma generate
pnpm --dir apps/api run build
pnpm --dir apps/api exec eslint src test
pnpm test
pnpm --dir apps/web run lint
pnpm --dir apps/web run build
bash infrastructure/pilot/verify.sh
bash infrastructure/pilot/browser-check.sh
