#!/bin/bash
# Build the isolated candidate only. This does not package or launch the stable server.
set -euo pipefail
if [[ $# -lt 2 || $# -gt 3 ]]; then
  echo '用法: build-rc.sh 输出目录 Node运行时目录（bin/node, LICENSE） [第二架构运行时目录]' >&2; exit 2
fi
project="$(cd "$(dirname "$0")/../.." && pwd)"
desktop="$project/desktop/macos"
output="$1";shift
stage="$(mktemp -d /tmp/niuma-native-rc.XXXXXXXX)"
trap 'rm -rf "$stage"' EXIT
mkdir -p "$output"
rc_version="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["version"])' "$project/frontend/package.json")"
if [[ ! "$rc_version" =~ ^[0-9]+\.[0-9]+\.[0-9]+-rc\.[0-9]+$ ]]; then echo '候选版本号无效' >&2;exit 2;fi
baseversion="${rc_version%-rc.*}"
candidate="${rc_version##*.}"
version="$rc_version"
app_name="牛马罗盘测试版"
bundle_id="com.niuma.compass.desktop.rc"
binary_build="1300$candidate"
prefix="Niuma-Compass"
guide="测试版使用说明.txt"
local_port=""
if [[ "${NIUMA_LOCAL_RELEASE:-0}" == "1" ]]; then
  local_node="$(cd "$1" && pwd)/bin/node"
  metadata="$(cd "$project"; "$local_node" --input-type=module -e 'import {localDesktopRelease as m} from "./database/desktop-local-release.mjs"; console.log(m.version,m.build,m.port)' </dev/null)"
  read -r version binary_build local_port <<< "$metadata"
  [[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ && "$binary_build" =~ ^[0-9]+$ && "$local_port" =~ ^[0-9]+$ && "$local_port" -le 65535 && "$local_port" -gt 0 ]] || { echo '本地版发布配置无效' >&2;exit 2; }
  baseversion="$version"; app_name="牛马罗盘本地版"; bundle_id="com.niuma.compass.desktop.local"
  prefix="Niuma-Compass-Local"; guide="本地版使用说明.txt"
fi
app="$stage/distribution/$app_name.app"
bundle="$app/Contents"
workbench="$bundle/Resources/workbench"
mkdir -p "$bundle/MacOS" "$bundle/Helpers" "$workbench"
runtimes=()
node_version=""
for runtime in "$@"; do
  [[ -x "$runtime/bin/node" && -f "$runtime/LICENSE" ]] || { echo "Node运行时缺少可执行文件或许可证" >&2;exit 2; }
  v="$("$runtime/bin/node" -p 'process.versions.node')"
  [[ "${v%%.*}" -ge 24 ]] || { echo '需要 Node 24 或以上' >&2;exit 2; }
  [[ -z "$node_version" || "$node_version" == "$v" ]] || { echo '不同架构的 Node 版本不一致' >&2;exit 2; }
  node_version="$v"
  if ! /usr/bin/otool -L "$runtime/bin/node" | /usr/bin/awk '/^[[:space:]]/ && $1 !~ /^\/usr\/lib\// && $1 !~ /^\/System\/Library\// {failed=1} END{exit failed}'; then
    echo 'Node 运行时有外部动态库依赖，不允许打包' >&2;exit 2
  fi
  runtimes+=("$runtime/bin/node")
done
if [[ ${#runtimes[@]} -eq 2 ]]; then
  /usr/bin/lipo -create "${runtimes[@]}" -output "$bundle/Helpers/node"
else
  install -m 755 "${runtimes[0]}" "$bundle/Helpers/node"
fi
chmod 755 "$bundle/Helpers/node"
read -r -a arches <<< "$(/usr/bin/lipo -archs "$bundle/Helpers/node")"
case "${#arches[@]}:${arches[0]}" in
  2:*) variant=Universal ;;
  1:arm64) variant=AppleSilicon ;;
  1:x86_64) variant=Intel ;;
  *) echo '不支持的架构' >&2;exit 2;;
esac
flags=();for arch in "${arches[@]}"; do flags+=(-arch "$arch");done
if [[ "${NIUMA_LOCAL_RELEASE:-0}" == "1" ]]; then flags+=(-DNIUMA_LOCAL_RELEASE=1 "-DNIUMA_LOCAL_PORT_TEXT=\"$local_port\"");fi
install -m 644 "$1/LICENSE" "$bundle/Resources/Node-LICENSE.txt"
install -m 644 "$desktop/Info.plist" "$bundle/Info.plist"
plist="$bundle/Info.plist"
for field in CFBundleDisplayName CFBundleName; do /usr/libexec/PlistBuddy -c "Set $field $app_name" "$plist";done
/usr/libexec/PlistBuddy -c "Set CFBundleIdentifier $bundle_id" "$plist"
/usr/libexec/PlistBuddy -c "Set CFBundleShortVersionString $baseversion" "$plist"
/usr/libexec/PlistBuddy -c "Set CFBundleVersion $binary_build" "$plist"
/usr/libexec/PlistBuddy -c "Add NIUMAReleaseVersion string $version" "$plist"
mkdir -p "$workbench/database/migrations" "$workbench/ai" "$workbench/dist"
bash "$project/desktop/macos/copy-runtime-modules.sh" "$workbench/database"
install -m 644 "$project"/database/migrations/*.sql "$workbench/database/migrations"
install -m 644 "$project"/ai/*.mjs "$workbench/ai"
install -m 644 "$project/im-intake.mjs" "$project/archive-search.mjs" "$project/integrations.mjs" "$project/weixin.mjs" "$workbench"
mkdir -p "$workbench/vendor/QRCode"
install -m 644 "$project"/vendor/QRCode/* "$workbench/vendor/QRCode/"
if [[ -n "$local_port" ]]; then
  mkdir -p "$workbench/integrations/deepseek-harness"
  install -m 644 "$project"/integrations/deepseek-harness/{server,workspace-bridge}.mjs "$workbench/integrations/deepseek-harness/"
  # Only the server-side classification rules and icon are needed by the local release.
  install -m 644 "$project/dist/intake-rules.js" "$project/dist/compass-mark.svg" "$workbench/dist"
  [[ -f "$project/frontend/build/index.html" ]] || { echo '请先构建 Vue 正式入口' >&2; exit 2; }
else
  install -m 644 "$project"/dist/* "$workbench/dist"
fi
if [[ -f "$project/frontend/build/index.html" ]]; then
  mkdir -p "$workbench/frontend/build/assets"
  install -m 644 "$project/frontend/build/index.html" "$workbench/frontend/build/"
  install -m 644 "$project"/frontend/build/assets/* "$workbench/frontend/build/assets/"
fi
install -m 644 "$project/vendor/LICENSE-Vue.txt" "$bundle/Resources/Vue-LICENSE.txt"
install -m 644 "$desktop/$guide" "$stage/distribution/使用说明.txt"
/usr/bin/clang "${flags[@]}" -mmacosx-version-min=13.5 -fobjc-arc -Wall -fmodules-cache-path="$stage/clang-cache" \
  -framework AppKit -framework Security "$desktop/RCLauncher.m" -o "$bundle/MacOS/NiumaCompass"
icon_args=("$stage/AppIcon.iconset" "$stage/Fallback.icns")
if [[ "${NIUMA_LOCAL_RELEASE:-0}" == "1" ]]; then icon_args+=("$bundle/Resources/MenuCompass.png");fi
/usr/bin/swift -module-cache-path "$stage/swift-cache" -Xcc "-fmodules-cache-path=$stage/swift-cache" "$desktop/AppIcon.swift" "${icon_args[@]}"
if /usr/bin/iconutil -c icns "$stage/AppIcon.iconset" -o "$stage/AppIcon.icns" 2>/dev/null; then
  install -m 644 "$stage/AppIcon.icns" "$bundle/Resources/AppIcon.icns"
else
  install -m 644 "$stage/Fallback.icns" "$bundle/Resources/AppIcon.icns"
fi
# The Apple Silicon delivery must never use an Intel slice or an Intel-only helper.
# Do not set the native-only flag for Universal until separately validated on Intel hardware.
if [[ "$variant" == "AppleSilicon" ]]; then
  /usr/libexec/PlistBuddy -c 'Add LSRequiresNativeExecution bool true' "$plist"
  while IFS= read -r -d '' member; do
    kind="$(/usr/bin/file -b "$member")"
    if [[ "$kind" == *Mach-O* ]]; then
      [[ "$(/usr/bin/lipo -archs "$member")" == arm64 ]] || { echo "Apple Silicon 包含非 ARM64 组件：$member" >&2;exit 2; }
      if ! /usr/bin/otool -L "$member" | /usr/bin/awk '/^[[:space:]]/ && $1 !~ /^\/usr\/lib\// && $1 !~ /^\/System\/Library\// {failed=1} END{exit failed}'; then
        echo "Apple Silicon 组件存在未核实的动态库：$member" >&2;exit 2
      fi
      echo "ARM64 组件：${member#"$bundle"/}"
    fi
  done < <(find "$bundle" -type f -print0)
fi
/usr/bin/plutil -lint "$plist"
/usr/bin/codesign --force --sign - "$bundle/Helpers/node"
/usr/bin/codesign --force --sign - "$app"
/usr/bin/codesign --verify --deep --strict "$app"
for arch in "${arches[@]}"; do
  expected="$arch"; [[ "$arch" != x86_64 ]] || expected=x64
  result="$(/usr/bin/env -i PATH=/usr/bin:/bin /usr/bin/arch "-$arch" "$bundle/MacOS/NiumaCompass" --self-test)"
  printf '%s\n' "$result"
  [[ "$result" == *"自检通过（${expected}，内置 Node.js"* ]] || { echo "未确认 $arch 自检实际运行" >&2;exit 1; }
done
dest="$output/$prefix-$version-macOS-$variant.zip"
[[ ! -e "$dest" ]] || { echo '拒绝覆盖已有发布包' >&2;exit 2; }
/usr/bin/ditto -c -k --sequesterRsrc "$stage/distribution" "$stage/rc.zip"
mv "$stage/rc.zip" "$dest"
printf '%s\n' "$dest"
