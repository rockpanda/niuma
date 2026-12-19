#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
if [[ ! -f database/preview-server.mjs && -f ../database/preview-server.mjs ]]; then cd ..; fi
if [[ ! -f database/preview-server.mjs ]]; then echo '请先完整解压预览包。'; exit 2; fi
node_bin="${NIUMA_NODE_BIN:-}"
if [[ -z "$node_bin" ]]; then node_bin="$(command -v node || true)"; fi
if [[ -z "$node_bin" && -x /opt/homebrew/bin/node ]]; then node_bin=/opt/homebrew/bin/node; fi
if [[ -z "$node_bin" && -x /usr/local/bin/node ]]; then node_bin=/usr/local/bin/node; fi
if [[ -z "$node_bin" ]] || ! "$node_bin" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 24 ? 0 : 1)'; then
  echo '此预览需要 Node.js 24 或以上。可设置 NIUMA_NODE_BIN 指向可用的 Node。'
  exit 2
fi
if [[ -z "${NIUMA_PREVIEW_KEY:-}" ]]; then
  read -r -s -p '请设置临时预览口令（至少 16 字符，输入不显示）：' NIUMA_PREVIEW_KEY
  printf '\n'
  export NIUMA_PREVIEW_KEY
fi
# Allow UI selection without having to specify a workspace for the demo.
mode_set=false
for arg in "$@"; do
  if [[ "$arg" == --demo || "$arg" == --workspace || "$arg" == --workspace=* ]]; then mode_set=true; fi
done
if [[ "$mode_set" == false ]]; then set -- --demo "$@"; fi
exec "$node_bin" database/preview-server.mjs "$@" --port "${NIUMA_PREVIEW_PORT:-64130}"
