#!/bin/bash
# Persistent, isolated RC only; the stable workspace is never discovered.
set -euo pipefail
cd "$(dirname "$0")"
if [[ ! -f database/preview-server.mjs && -f ../database/preview-server.mjs ]]; then cd ..; fi
root="$(pwd -P)"
node_bin="${NIUMA_NODE_BIN:-$(command -v node || true)}"
if [[ -z "$node_bin" && -x /opt/homebrew/bin/node ]]; then node_bin=/opt/homebrew/bin/node; fi
if [[ -z "$node_bin" && -x /usr/local/bin/node ]]; then node_bin=/usr/local/bin/node; fi
if [[ -z "$node_bin" ]] || ! "$node_bin" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 24 ? 0 : 1)'; then
  echo '牛马罗盘测试版需要 Node.js 24 或以上。'
  exit 2
fi
# No legacy workspaces, account settings or external tokens.
unset NIUMA_PREVIEW_KEY NIUMA_PREVIEW_HEARING_TOKEN NIUMA_WORKBENCH_FIXTURE_HEARING_TOKEN
umask 077
workspace="$root/data-rc1"
if [[ -L "$workspace" ]]; then echo '拒绝使用符号链接作为测试工作区。' >&2; exit 2; fi
if [[ ! -e "$workspace" ]]; then
  "$node_bin" --input-type=module -e 'import {migrateLegacy} from "./database/legacy-import.mjs";migrateLegacy({browser:{tasks:[],lists:[]},output:process.argv[1]});' "$workspace"
fi
if [[ ! -d "$workspace" || -L "$workspace" ]]; then echo '测试目录无效，不会覆盖现有文件。' >&2; exit 2; fi
echo "测试数据目录：${workspace}（关闭后保留；不要替换正式工作区）"
args=(--workspace "$workspace" --ui workbench --port "${NIUMA_RC_PORT:-64146}")
if [[ "${1:-}" != "--no-open" ]]; then args+=(--open); fi
exec "$node_bin" database/preview-server.mjs "${args[@]}"
