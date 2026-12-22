#!/usr/bin/env python3
"""Build only from named Git objects. Never package a working directory, data or environment."""
import argparse
import hashlib
from pathlib import Path, PurePosixPath
import re
import subprocess
import zipfile

REPO = Path(__file__).resolve().parent.parent
FALLBACK = '615ba3a0df8085e460882663b81225a7c7cd707c'
STABLE_REF = 'refs/tags/1.2.3'
MAIN_EXACT = {
    'im-intake.mjs', 'AGENTS.md', 'CHANGELOG.md', 'README.md',
    'docs/V1.3.0-MIGRATION.md', 'docs/V1.3.0-UI-PARITY.md',
    'preview/ACCEPTANCE-V1.3-V1.5.md', 'preview/WORKBENCH-SQLITE.md',
    'preview/打开前后端联调.command', 'preview/打开后台调度模拟.command',
    'preview/启动测试版.command', 'preview/RC-RELEASE.md', 'preview/README.md', 'preview/启动预览.command',
    'preview/index.html', 'preview/app.js', 'preview/style.css', 'test/rc-launch.test.mjs',
    'preview/report-model-probe.mjs',
    'frontend/checks/rollback-runtime.mjs', 'frontend/checks/sqlite-workbench-browser.mjs',
    'frontend/checks/sqlite-reporting-browser.mjs', 'frontend/checks/sqlite-catalog-parity.mjs',
    'frontend/checks/sqlite-organizer-parity.mjs', 'test/report-model-probe.test.mjs',
}
LEGACY_EXACT = {'server.mjs', 'archive-search.mjs', 'background-intake.mjs', 'harness-gateway.mjs',
                'harness-token-files.mjs', 'im-intake.mjs', 'integrations.mjs', 'private-sync.mjs',
                'wechat-reminders.mjs', 'weixin.mjs'}
SIMPLE_ASSETS = re.compile(r'(?:dist/[\w-]+\.(?:js|html|css)|dist/compass-mark\.svg|vendor/(?:LICENSE-Vue\.txt|QRCode/[\w-]+\.(?:js|txt)))', re.ASCII)
DB_ASSETS = re.compile(r'(?:database/[\w-]+\.mjs|database/migrations/\d{3}-[\w-]+\.sql|ai/[\w-]+\.mjs)', re.ASCII)

def git(*args):
    return subprocess.check_output(['git', *args], cwd=REPO)

def resolve(ref):
    return git('rev-parse', '--verify', '--end-of-options', ref + '^{commit}').decode().strip()

def selected(path, scope):
    if SIMPLE_ASSETS.fullmatch(path):
        return True
    if scope != 'legacy' and DB_ASSETS.fullmatch(path):
        return True
    return path in {'main': MAIN_EXACT | LEGACY_EXACT, 'fallback': {'im-intake.mjs', 'archive-search.mjs'}, 'legacy': LEGACY_EXACT}[scope]

def entries(commit, scope):
    result = {}
    for raw in git('ls-tree', '-r', '-z', commit).split(b'\0'):
        if not raw:
            continue
        descriptor, value = raw.split(b'\t', 1)
        path = value.decode()
        if not selected(path, scope):
            continue
        mode, kind, oid = descriptor.decode().split()
        if kind != 'blob' or mode not in ('100644', '100755'):
            raise ValueError(f'不支持非普通文件：{path}')
        data = git('cat-file', 'blob', oid)
        if len(data) > 4 * 1024 * 1024:
            raise ValueError(f'超出打包上限：{path}')
        result[path] = (int(mode, 8), data)
    minimum = {'main': {'database/preview-server.mjs', 'dist/workbench-board.js', 'preview/report-model-probe.mjs',
                         'preview/ACCEPTANCE-V1.3-V1.5.md', 'frontend/checks/rollback-runtime.mjs'},
               'fallback': {'database/preview-server.mjs', 'dist/workbench-board.js'},
               'legacy': {'server.mjs', 'dist/app.js', 'dist/index.html'}}[scope]
    if minimum - result.keys():
        raise ValueError(f'缺少 {scope} 打包文件：{sorted(minimum - result.keys())}')
    return result

def write_archive(output, refs):
    payload = {}
    for scope, commit in refs.items():
        base = '' if scope == 'main' else 'rehearsal/' + scope + '/'
        for path, item in entries(commit, scope).items():
            payload[base + path] = item
    contents = ['# 牛马罗盘预发行测试包；不含真实工作区、账号或凭据。']
    contents += [f'# {key}: {ref}' for key, ref in refs.items()]
    contents += [hashlib.sha256(data).hexdigest() + '  ' + path for path, (_, data) in sorted(payload.items())]
    payload['MANIFEST.sha256'] = (0o100644, ('\n'.join(contents)+'\n').encode())
    with zipfile.ZipFile(output, 'x', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for path, (mode, data) in sorted(payload.items()):
            zip_path = PurePosixPath('Niuma-Workbench-Candidate') / path
            info = zipfile.ZipInfo(str(zip_path))
            info.create_system = 3
            info.external_attr = mode << 16
            info.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(info, data)

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    parser.add_argument('--ref', default='HEAD', help='Committed candidate to package')
    args = parser.parse_args()
    if args.output.suffix != '.zip' or args.output.exists():
        parser.error('请指定一个尚不存在的 .zip 文件')
    refs = {'main': resolve(args.ref), 'fallback': resolve(FALLBACK), 'legacy': resolve(STABLE_REF)}
    write_archive(args.output, refs)
    print(f'{args.output.name}  {hashlib.sha256(args.output.read_bytes()).hexdigest()}')
