#!/bin/bash
set -euo pipefail

if [[ $# != 2 ]]; then
    echo '用法：build.sh 输出目录 Node.js运行时目录（包含 bin/node 和 LICENSE）' >&2
    exit 2
fi

project="$(cd "$(dirname "$0")/../.." && pwd)"
desktop="$project/desktop/macos"
output="$1"
runtime="$2"
if [[ ! -x "$runtime/bin/node" || ! -f "$runtime/LICENSE" ]]; then
    echo '运行时目录缺少 bin/node 或 LICENSE' >&2
    exit 2
fi
if [[ "$("$runtime/bin/node" -p 'Number(process.versions.node.split(".")[0]) >= 20')" != true ]]; then
    echo '需要 Node.js 20 或以上的 macOS 运行时' >&2
    exit 2
fi

if ! /usr/bin/otool -L "$runtime/bin/node" | /usr/bin/awk '/^[[:space:]]/ && $1 !~ /^\/usr\/lib\// && $1 !~ /^\/System\/Library\// {failed=1} END {exit failed}'; then
    echo '请提供可独立运行的 Node.js 二进制及 LICENSE，当前运行时依赖其他目录中的动态库' >&2
    exit 2
fi

read -r -a architectures <<< "$(/usr/bin/lipo -archs "$runtime/bin/node")"
case "${#architectures[@]}:${architectures[0]}" in
    2:*) variant=Universal ;;
    1:x86_64) variant=Intel ;;
    1:arm64) variant=AppleSilicon ;;
    *) echo '运行时采用未支持的 macOS 架构' >&2; exit 2 ;;
esac
arch_flags=()
for arch in "${architectures[@]}"; do arch_flags+=(-arch "$arch"); done

stage="$(mktemp -d /tmp/niuma-macos.XXXXXXXX)"
trap 'rm -rf "$stage"' EXIT
mkdir -p "$output"
distribution="$stage/distribution"
app="$distribution/牛马罗盘.app"
bundle="$app/Contents"
workbench="$bundle/Resources/workbench"
mkdir -p "$bundle/MacOS" "$bundle/Helpers" "$workbench"
version="$(sed -nE 's/^[[:space:]]*<span class="sidebar-version"[^>]*>v([0-9]+\.[0-9]+\.[0-9]+)<\/span>$/\1/p' "$project/dist/index.html")"
if [[ -z "$version" ]]; then
    echo '工作台页面缺少版本号' >&2
    exit 1
fi
install -m 644 "$desktop/Info.plist" "$bundle/Info.plist"
/usr/libexec/PlistBuddy -c "Set CFBundleShortVersionString $version" "$bundle/Info.plist"
install -m 755 "$runtime/bin/node" "$bundle/Helpers/node"
install -m 644 "$runtime/LICENSE" "$bundle/Resources/Node-LICENSE.txt"
install -m 644 "$project/server.mjs" "$project/private-sync.mjs" "$project/integrations.mjs" "$project/im-intake.mjs" "$project/weixin.mjs" "$project/wechat-reminders.mjs" "$project/background-intake.mjs" "$project/archive-search.mjs" "$project/harness-gateway.mjs" "$project/harness-token-files.mjs" "$desktop/desktop-entry.mjs" "$workbench"
mkdir -p "$workbench/ai"
install -m 644 "$project"/ai/*.mjs "$workbench/ai"
mkdir -p "$workbench/vendor/QRCode"
install -m 644 "$project"/vendor/QRCode/* "$workbench/vendor/QRCode"
mkdir "$workbench/dist"
install -m 644 "$project"/dist/* "$workbench/dist"
install -m 644 "$desktop/使用说明.txt" "$distribution/使用说明.txt"

/usr/bin/clang "${arch_flags[@]}" -mmacosx-version-min=13.5 -fobjc-arc -Wall -fmodules-cache-path="$stage/clang-cache" \
    -framework AppKit -framework Security "$desktop/Launcher.m" -o "$bundle/MacOS/NiumaCompass"
/usr/bin/swift -module-cache-path "$stage/swift-cache" -Xcc "-fmodules-cache-path=$stage/swift-cache" "$desktop/AppIcon.swift" "$stage/AppIcon.iconset" "$stage/Fallback.icns"
if /usr/bin/iconutil -c icns "$stage/AppIcon.iconset" -o "$stage/AppIcon.icns"; then
    install -m 644 "$stage/AppIcon.icns" "$bundle/Resources/AppIcon.icns"
else
    install -m 644 "$stage/Fallback.icns" "$bundle/Resources/AppIcon.icns"
fi
/usr/bin/plutil -lint "$bundle/Info.plist"
/usr/bin/codesign --force --sign - "$bundle/Helpers/node"
/usr/bin/codesign --force --sign - "$app"
/usr/bin/codesign --verify --deep --strict "$app"
/usr/bin/env -i PATH=/usr/bin:/bin "$bundle/MacOS/NiumaCompass" --self-test

archive="$stage/desktop.zip"
/usr/bin/ditto -c -k --sequesterRsrc "$distribution" "$archive"
destination="$output/Niuma-Compass-$version-macOS-$variant.zip"
mv "$archive" "$destination"
printf '%s\n' "$destination"
