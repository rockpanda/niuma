#!/bin/bash
# NIUMA_LOCAL_MANAGED_LAUNCHER=1
set -euo pipefail
umask 077
root="$HOME/Library/Application Support/牛马罗盘本地版/launcher"
if [[ ! -f "$root/active-release" || -L "$root/active-release" ]]; then
  printf '%s\n' '牛马罗盘程序还未安装。'; exit 1
fi
IFS= read -r generation < "$root/active-release"
if [[ ! "$generation" =~ ^[0-9]+\.[0-9]+\.[0-9]+-[0-9a-f]{12}$ ]]; then
  printf '%s\n' '启动文件中的版本标识无效。'; exit 1
fi
runtime="$root/releases/$generation"
if [[ ! -x "$runtime/node" || ! -f "$runtime/workbench/database/local-command-entry.mjs" ]]; then
  printf '%s\n' '牛马罗盘程序文件不完整，请更新后重试。'; exit 1
fi
exec /usr/bin/env -i HOME="$HOME" TMPDIR="${TMPDIR:-/tmp}" PATH=/usr/bin:/bin NIUMA_LOCAL_GENERATION="$generation" \
  "$runtime/node" "$runtime/workbench/database/local-command-entry.mjs"
