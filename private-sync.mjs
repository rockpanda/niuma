import {createHash, randomUUID} from 'node:crypto';
import {createReadStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

const hashPattern = /^[0-9a-f]{64}$/;
const revisionPattern = /^[0-9a-f-]{36}$/;
const fieldPattern = /^[A-Za-z][A-Za-z0-9_]{0,79}$/;
const maxBlob = 50 * 1024 * 1024;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const error = (status, message) => { throw Object.assign(new Error(message), {status}); };

function save(path, value) {
  const temporary = path + '.tmp';
  writeFileSync(temporary, value, {mode:0o600});
  renameSync(temporary, path);
}

export async function readBytes(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) {
      req.resume();
      error(413, '请求超过大小限制');
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function validPairs(rows, idPattern, max) {
  return Array.isArray(rows) && rows.length <= max &&
    rows.every(row => Array.isArray(row) && row.length === 2 && typeof row[0] === 'string' &&
      idPattern.test(row[0]) && typeof row[1] === 'string' && hashPattern.test(row[1])) &&
    new Set(rows.map(([id]) => id)).size === rows.length;
}

export function privateStorage(dir) {
  const blobs = join(dir, 'blobs');
  const revisions = join(dir, 'revisions');
  for (const path of [dir, blobs, revisions]) mkdirSync(path, {recursive:true,mode:0o700});
  const headPath = join(dir, 'HEAD');
  const head = () => existsSync(headPath) ? readFileSync(headPath, 'utf8') : null;
  const revision = id => {
    if (typeof id !== 'string' || !revisionPattern.test(id)) error(404, '找不到该备份版本');
    const path = join(revisions, id + '.json');
    if (!existsSync(path)) error(404, '找不到该备份版本');
    return JSON.parse(readFileSync(path, 'utf8'));
  };
  const blobPath = hash => {
    if (typeof hash !== 'string' || !hashPattern.test(hash)) error(400, '存储块标识无效');
    return join(blobs, hash);
  };
  const summary = ({id, created, device, parent}) => ({id, created, device, parent});

  return async function handle({req, res, route, query, respond, body, authorized=()=>true}) {
    if (req.method === 'GET' && route === '/private/head') {
      const id = head();
      return respond(200, {version:id ? summary(revision(id)) : null});
    }
    if (req.method === 'GET' && route === '/private/history') {
      let id = query.get('before') ? revision(query.get('before')).parent : head();
      const versions = [];
      while (id && versions.length < 50) {
        const item = revision(id);
        versions.push(summary(item));
        id = item.parent;
      }
      return respond(200, {versions, next:id ? versions.at(-1).id : null});
    }
    if (req.method === 'GET' && route === '/private/revision') {
      return respond(200, revision(query.get('id')));
    }
    if (route.startsWith('/private/blob/')) {
      const hash = route.slice('/private/blob/'.length);
      const path = blobPath(hash);
      if (req.method === 'GET') {
        if (!existsSync(path)) error(404, '备份块缺失');
        const stream = createReadStream(path);
        res.writeHead(200, {'Content-Type':'application/octet-stream','Content-Length':statSync(path).size});
        stream.on('error', () => res.destroy());
        res.on('close', () => stream.destroy());
        stream.pipe(res);
        return;
      }
      if (req.method === 'PUT') {
        if (req.headers['content-type'] !== 'application/octet-stream') error(415, '请上传二进制存储块');
        const bytes = await readBytes(req, maxBlob);
        if (!authorized()) error(401, '同步授权已失效');
        if (hash !== digest(bytes)) error(422, '存储块校验失败');
        if (!existsSync(path)) save(path, bytes);
        return respond(200, {ok:true});
      }
    }
    if (req.method === 'POST' && route === '/private/missing') {
      if (!Array.isArray(body.hashes) || body.hashes.length > 20000) error(400, '存储块清单无效');
      return respond(200, {hashes:[...new Set(body.hashes)].filter(hash => !existsSync(blobPath(hash)))});
    }
    if (req.method === 'POST' && route === '/private/commit') {
      const {baseVersion, fields, files, device} = body;
      if (baseVersion !== head()) error(409, '远端已有其他设备保存的版本，请先处理冲突');
      if (!validPairs(fields, fieldPattern, 128) ||
          !['tasks','lists','settings'].every(name => fields.some(([id]) => id === name)) ||
          !validPairs(files, /^[A-Za-z0-9_-]{1,120}$/, 19872) ||
          typeof device !== 'string' || !device.trim() || device.length > 80) error(400, '备份清单无效');
      if ([...fields,...files].some(([,hash]) => !existsSync(blobPath(hash)))) error(422, '备份块未上传完整');
      if (baseVersion) {
        const last = revision(baseVersion);
        if (JSON.stringify([last.fields,last.files]) === JSON.stringify([fields,files])) {
          return respond(200, {version:summary(last)});
        }
      }
      const item = {id:randomUUID(), parent:baseVersion, created:new Date().toISOString(), device:device.trim(), fields, files};
      save(join(revisions, item.id + '.json'), JSON.stringify(item));
      save(headPath, item.id);
      return respond(201, {version:summary(item)});
    }
    error(404, '私有同步接口不存在');
  };
}
