#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
if [[ ! -f preview/workbench-review.mjs && -f ../preview/workbench-review.mjs ]]; then cd ..; fi
node_bin="$(command -v node || true)"
if [[ -z "$node_bin" && -x /opt/homebrew/bin/node ]]; then node_bin=/opt/homebrew/bin/node; fi
if [[ -z "$node_bin" && -x /usr/local/bin/node ]]; then node_bin=/usr/local/bin/node; fi
if [[ -z "$node_bin" ]] || ! "$node_bin" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 24 ? 0 : 1)'; then
  echo '验收版需要 Node.js 24 或更新版本。'
  exit 2
fi
exec "$node_bin" preview/workbench-review.mjs "$@"
