#!/bin/bash
# Install only program files. Never copy, replace, or migrate the workspace.
set -euo pipefail
umask 077
if [[ $# != 2 || ! "$2" =~ ^[a-f0-9]{64}$ ]]; then
  echo '用法: install-local-launcher.sh 已签名的本地版ZIP 预期SHA256' >&2;exit 2
fi
archive="$1"; expected="$2"
desktop="$(cd "$(dirname "$0")" && pwd -P)"
project="$(cd "$desktop/../.." && pwd -P)"
actual="$(/usr/bin/shasum -a 256 "$archive" | /usr/bin/awk '{print $1}')"
[[ "$actual" == "$expected" ]] || { echo '安装包校验不符，未更新。' >&2;exit 2; }
support="$HOME/Library/Application Support/牛马罗盘本地版"
launcher="$support/launcher"
shortcut="$HOME/Desktop/启动牛马罗盘.command"
# Check all touched app-owned directories and only replace our own shortcut.
for dir in "$support" "$launcher" "$launcher/releases"; do
  if [[ ! -e "$dir" && ! -L "$dir" ]];then /bin/mkdir -m 700 "$dir";fi
  perms="$(/usr/bin/stat -f '%Sp:%u' "$dir")"
  [[ -d "$dir" && ! -L "$dir" && "$perms" == "drwx------:$(/usr/bin/id -u)" ]] ||
    { echo '目录权限不安全，未安装启动文件。' >&2;exit 2; }
done
if [[ -e "$shortcut" || -L "$shortcut" ]]; then
  [[ -f "$shortcut" && ! -L "$shortcut" ]] && /usr/bin/grep -Fxq '# NIUMA_LOCAL_MANAGED_LAUNCHER=1' "$shortcut" ||
    { echo '桌面已存在其他同名启动文件，未覆盖。' >&2;exit 2; }
fi
if [[ -e "$launcher/active-release" || -L "$launcher/active-release" ]]; then
  [[ -f "$launcher/active-release" && ! -L "$launcher/active-release" ]] || { echo '版本选择文件不安全。' >&2;exit 2; }
fi
stage="$(/usr/bin/mktemp -d "$launcher/.install.XXXXXXXX")"
shortcut_tmp=''
cleanup(){ /bin/rm -rf "$stage"; if [[ -n "$shortcut_tmp" ]]; then /bin/rm -f "$shortcut_tmp"; fi; }
trap cleanup EXIT
/usr/bin/ditto -x -k "$archive" "$stage/unpacked"
bundle="$stage/unpacked/牛马罗盘本地版.app"
/usr/bin/codesign --verify --deep --strict "$bundle"
version="$(/usr/libexec/PlistBuddy -c 'Print NIUMAReleaseVersion' "$bundle/Contents/Info.plist")"
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo '版本号无效。' >&2;exit 2; }
/usr/bin/lipo -archs "$bundle/Contents/Helpers/node" | /usr/bin/grep -Fxq arm64
/bin/mkdir "$stage/release"
/usr/bin/install -m 700 "$bundle/Contents/Helpers/node" "$stage/release/node"
/usr/bin/ditto "$bundle/Contents/Resources/workbench" "$stage/release/workbench"
/usr/bin/install -m 600 "$project/database/local-command-entry.mjs" "$stage/release/workbench/database/local-command-entry.mjs"
/usr/bin/install -m 600 "$bundle/Contents/Resources/Node-LICENSE.txt" "$stage/release/Node-LICENSE.txt"
revision="$(/usr/bin/shasum -a 256 "$project/database/local-command-entry.mjs" | /usr/bin/awk '{print $1}')"
generation="$version-$(printf '%s%s' "$actual" "$revision" | /usr/bin/shasum -a 256 | /usr/bin/cut -c1-12)"
NIUMA_LOCAL_GENERATION="$generation" "$stage/release/node" "$stage/release/workbench/database/local-command-entry.mjs" --self-test
release="$launcher/releases/$generation"
if [[ -e "$release" || -L "$release" ]]; then
  [[ -d "$release" && ! -L "$release" ]] || { echo '目标程序目录不安全。' >&2;exit 2; }
  /usr/bin/cmp "$stage/release/node" "$release/node"
  /usr/bin/diff -rq "$stage/release/workbench" "$release/workbench"
else
  /bin/mv "$stage/release" "$release"
fi
# Atomic pointer swap: an already running release keeps its own files.
printf '%s\n' "$generation" > "$stage/active-release"
/bin/mv -f "$stage/active-release" "$launcher/active-release"
shortcut_tmp="$(/usr/bin/mktemp "$HOME/Desktop/.niuma-launcher.XXXXXXXX")"
/usr/bin/install -m 700 "$desktop/launch-local.command" "$shortcut_tmp"
/bin/mv -f "$shortcut_tmp" "$shortcut"
shortcut_tmp=''
printf '启动文件已就绪：%s\n当前版本：%s\n' "$shortcut" "$version"
