#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
if [[ ! -f database/preview-server.mjs && -f ../database/preview-server.mjs ]]; then cd ..; fi
node_bin="$(printenv NIUMA_NODE_BIN || true)"
if [[ -z "$node_bin" ]]; then node_bin="$(command -v node || true)"; fi
if [[ -z "$node_bin" && -x /opt/homebrew/bin/node ]]; then node_bin=/opt/homebrew/bin/node; fi
if [[ -z "$node_bin" && -x /usr/local/bin/node ]]; then node_bin=/usr/local/bin/node; fi
if [[ -z "$node_bin" ]] || ! "$node_bin" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 24 ? 0 : 1)'; then
  echo '此联调版需要 Node.js 24 或以上。'
  exit 2
fi
unset NIUMA_PREVIEW_KEY NIUMA_PREVIEW_HEARING_TOKEN
if [[ "${1:-}" == "--simulate-notifications" ]]; then
  exec "$node_bin" database/preview-server.mjs --demo --ui workbench --port 64144 --open --simulate-notifications
fi
exec "$node_bin" database/preview-server.mjs --demo --ui workbench --port 64142 --open
