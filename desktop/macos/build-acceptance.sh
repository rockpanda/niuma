#!/bin/bash
# Command-launcher acceptance distribution; independent of the installed stable app.
set -euo pipefail
[[ $# -eq 2 ]] || { echo '用法：build-acceptance.sh 输出目录 Node运行时目录（bin/node, LICENSE）' >&2;exit 2; }
project="$(cd "$(dirname "$0")/../.." && pwd)"
mkdir -p "$1"
output="$(cd "$1" && pwd)"
runtime="$(cd "$2" && pwd)"
node="$runtime/bin/node"
[[ -x "$node" && -f "$runtime/LICENSE" ]] || { echo '缺少独立 Node 运行时或许可证' >&2;exit 2; }
[[ "$("$node" -p 'process.versions.node.split(".")[0]')" -ge 24 ]] || { echo '需要 Node.js 24+' >&2;exit 2; }
case "$(/usr/bin/lipo -archs "$node")" in
  arm64) variant=AppleSilicon ;;
  x86_64) variant=Intel ;;
  "x86_64 arm64"|"arm64 x86_64") variant=Universal ;;
  *) echo '不支持的运行时架构' >&2;exit 2 ;;
esac
if ! /usr/bin/otool -L "$node" | /usr/bin/awk '/^[[:space:]]/ && $1 !~ /^\/usr\/lib\// && $1 !~ /^\/System\/Library\// {failed=1} END{exit failed}'; then
  echo 'Node 运行时依赖非系统动态库' >&2;exit 2
fi
read -r version port <<< "$(cd "$project"; "$node" --input-type=module -e 'import {acceptanceRelease as r} from "./database/acceptance-release.mjs"; console.log(r.version,r.port)')"
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+-rc\.[0-9]+$ && "$port" =~ ^[0-9]+$ ]] || exit 2
name="牛马罗盘验收版-v$version"
dest="$output/$name"
zip="$output/Niuma-Compass-$version-macOS-$variant.zip"
[[ ! -e "$dest" && ! -e "$zip" ]] || { echo '拒绝覆盖已存在的验收产物' >&2;exit 2; }
stage="$(mktemp -d /tmp/niuma-acceptance.XXXXXXXX)"
trap 'rm -rf "$stage"' EXIT
package="$stage/$name"
workbench="$package/workbench"
mkdir -p "$package/runtime/bin" "$workbench"/{database/migrations,ai,dist,vendor/QRCode,frontend/build/assets}
install -m 755 "$node" "$package/runtime/bin/node"
install -m 644 "$runtime/LICENSE" "$package/runtime/Node-LICENSE.txt"
bash "$project/desktop/macos/copy-runtime-modules.sh" "$workbench/database"
install -m 644 "$project"/database/migrations/*.sql "$workbench/database/migrations/"
install -m 644 "$project"/ai/*.mjs "$workbench/ai/"
install -m 644 "$project"/im-intake.mjs "$project/archive-search.mjs" "$project/integrations.mjs" "$project/weixin.mjs" "$workbench/"
install -m 644 "$project"/vendor/QRCode/* "$workbench/vendor/QRCode/"
install -m 644 "$project"/vendor/LICENSE-Vue.txt "$workbench/vendor/"
install -m 644 "$project"/dist/* "$workbench/dist/"
install -m 644 "$project/frontend/build/index.html" "$workbench/frontend/build/"
install -m 644 "$project"/frontend/build/assets/* "$workbench/frontend/build/assets/"
/usr/bin/codesign --verify --strict "$package/runtime/bin/node"
cat > "$package/启动牛马罗盘验收版.command" <<'LAUNCH'
#!/bin/bash
set -euo pipefail
base="$(cd "$(dirname "$0")" && pwd)"
exec "$base/runtime/bin/node" "$base/workbench/database/acceptance-command-entry.mjs" "$@"
LAUNCH
cat > "$package/启动经典界面（验收回退）.command" <<'LAUNCH'
#!/bin/bash
set -euo pipefail
base="$(cd "$(dirname "$0")" && pwd)"
exec "$base/启动牛马罗盘验收版.command" --classic "$@"
LAUNCH
chmod 755 "$package/"*.command
cat > "$package/使用说明.txt" <<GUIDE
牛马罗盘 v$version · macOS 验收候选
1. 双击「启动牛马罗盘验收版.command」，浏览器自动打开新 Vue Router 工作台。
2. 保持终端运行。测试结束按 Control+C 停止；不要关闭正式版。
3. 如新界面有问题，停止验收版，再双击「启动经典界面（验收回退）.command」；
   两个入口共用独立验收工作区（默认 127.0.0.1:${port}）。
4. 首次启动为空库，可手工建立测试任务，也可从个人设置显式导入已有 JSON 备份副本（不自动迁移）。
5. 正式版 65432、桌面正式启动文件和正式数据保持不变。请勿绑定正式版正在使用的微信或钉钉；
   正式版账号切换和外发需单独验收，模型配置也不会自动复制。
6. 无需安装 Node/npm；本包仅包含程序与运行时，不包含用户数据。
7. 本包适用于 ${variant}。真实渠道和客户端待验收，请先使用虚构内容，不要替换正式版。
8. 个人设置 → Agent 接入。通用 MCP 客户端命令选择本包 runtime/bin/node，
   参数用本包 workbench/database/agent-mcp.mjs 的绝对路径。端口为 ${port}。
   使用设置页的临时授权，先只读，完成后撤销。不要分享凭证。
9. AI 听记依赖外部提交，未开启自主拉取或跨设备同步。经典入口仅用于界面回退。
10. 详细步骤见随包 docs/QUICKSTART.md。
GUIDE
mkdir -p "$package/docs" "$package/integrations/deepseek-harness"
install -m 644 "$project/docs/QUICKSTART.md" "$project"/docs/V1.6-*.md "$package/docs/"
install -m 644 "$project/integrations/deepseek-harness/README.md" "$package/integrations/deepseek-harness/"
mkdir -p "$workbench/integrations/deepseek-harness"
install -m 644 "$project"/integrations/deepseek-harness/{server,workspace-bridge}.mjs "$workbench/integrations/deepseek-harness/"
# Verify both modes in fresh ephemeral test workspaces before packaging.
"$package/启动牛马罗盘验收版.command" --self-test
"$package/启动经典界面（验收回退）.command" --self-test
/usr/bin/ditto -c -k --keepParent "$package" "$stage/acceptance.zip"
mkdir "$stage/extracted"
/usr/bin/ditto -x -k "$stage/acceptance.zip" "$stage/extracted"
"$stage/extracted/$name/启动牛马罗盘验收版.command" --self-test
"$stage/extracted/$name/启动经典界面（验收回退）.command" --self-test
mv "$package" "$dest"
mv "$stage/acceptance.zip" "$zip"
printf '%s\n%s\n' "$dest" "$zip"
/usr/bin/shasum -a 256 "$zip"
