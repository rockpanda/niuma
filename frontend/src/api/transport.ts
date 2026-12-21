// One transport for both the original SQLite workbench and the routed Vue app.
// Only same-origin /api/ requests are allowed; credentials cannot follow redirects.
export class ApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

export interface RequestOptions {
  origin?: string
  fetchImpl?: typeof fetch
  signal?: AbortSignal
}

export function workspaceApiUrl(path: string, origin: string): URL {
  if (typeof path !== 'string' || !/^\/api\/(?!\/)/.test(path) || /[\\#\u0000-\u001f\u007f]/u.test(path)) {
    throw new Error('工作台 API 地址无效')
  }
  const url = new URL(path, origin)
  if (url.origin !== origin || !url.pathname.startsWith('/api/') || url.username || url.password) {
    throw new Error('工作台只能访问本机当前实例的 API')
  }
  return url
}

async function workspaceResponse<T>(response:Response):Promise<T>{
  let data: unknown
  try { data = await response.json() } catch {
    throw new ApiError(response.status, response.ok ? '本机服务没有返回有效数据' : '本机服务暂时不可用')
  }
  if (!response.ok || data === null || typeof data !== 'object') {
    const message = data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
      ? data.error : '本机服务暂时不可用'
    throw new ApiError(response.status, message)
  }
  return data as T
}

export async function requestWorkspaceBinary<T>(path:string,blob:Blob,options:RequestOptions={}):Promise<T>{
  const url=workspaceApiUrl(path,options.origin??globalThis.location.origin)
  const response=await (options.fetchImpl??globalThis.fetch)(url,{
    method:'POST',body:blob,headers:{'Content-Type':'application/octet-stream'},
    credentials:'same-origin',redirect:'error',cache:'no-store',...(options.signal?{signal:options.signal}:{})
  })
  return workspaceResponse<T>(response)
}

export async function requestWorkspaceJson<T = unknown>(path: string, body?: object, options: RequestOptions = {}): Promise<T> {
  const url = workspaceApiUrl(path, options.origin ?? globalThis.location.origin)
  const response = await (options.fetchImpl ?? globalThis.fetch)(url, {
    credentials: 'same-origin',
    redirect: 'error',
    cache: 'no-store',
    ...(options.signal ? { signal: options.signal } : {}),
    ...(body === undefined ? {} : {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  })
  return workspaceResponse<T>(response)
}
