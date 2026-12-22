#!/bin/bash
set -eu
cd "$(dirname "$0")"
runtime=node
if [[ "$(uname -m)" == arm64 && -x releases/node-24-arm64/bin/node ]]; then
  runtime="$PWD/releases/node-24-arm64/bin/node"
fi
if ! "$runtime" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 24 ? 0 : 1)' 2>/dev/null; then
  echo "请先安装 Node.js 24 或更新版本。"
  exit 1
fi
if [[ ! -f frontend/build/index.html ]]; then
  echo "请先在仓库根目录运行 npm --prefix frontend ci 和 npm --prefix frontend run build。"
  exit 1
fi
exec "$runtime" desktop/macos/tryout.mjs "$@"
