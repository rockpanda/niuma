import { requestWorkspaceBinary, requestWorkspaceJson, type RequestOptions } from './transport.ts'
import type { AttachmentEdit } from './task-commands'

export const ATTACHMENT_LIMIT=50*1024*1024
export const STAGED_COUNT=20
export const STAGED_LIMIT=200*1024*1024
export type AttachmentUpload={name:string;type:string;size:number;blob:Blob}
export type AttachmentDraft={keep:string[];files:AttachmentUpload[]}
export function validateAttachmentUploads(files:readonly AttachmentUpload[]){
  if(files.length>STAGED_COUNT||files.reduce((sum,file)=>sum+file.size,0)>STAGED_LIMIT)throw Error('待保存附件最多 20 个、200 MB，请分批保存。')
  for(const file of files){
    if(!file.name.trim()||file.name.length>255||/[\\/\x00-\x1f\x7f]/.test(file.name))throw Error('附件名称无效。')
    if(file.size>ATTACHMENT_LIMIT||file.blob.size!==file.size)throw Error('单个附件不能超过 50 MB。')
    if(file.type.length>150||/[\x00-\x1f\x7f]/.test(file.type))throw Error('附件类型无效。')
  }
}
export async function stageAttachment(file:AttachmentUpload,options:RequestOptions={}){
  validateAttachmentUploads([file])
  const path='/api/attachments/stage?'+new URLSearchParams({name:file.name,mime:file.type})
  const result=await requestWorkspaceBinary<{token:string;expiresAt:number}>(path,file.blob,options)
  if(typeof result.token!=='string'||!result.token)throw Error('附件服务没有返回有效凭证。')
  return result.token
}
export const discardAttachment=(token:string,options:RequestOptions={})=>requestWorkspaceJson('/api/attachments/discard',{token},options)
export const attachmentDownloadPath=(id:string)=>'/api/attachments/download?'+new URLSearchParams({id})
/** Stage only as part of a save. Failed mutations leave local files available
 * for retry, not server staging tokens. Discard is safe after consumption. */
export async function withAttachmentDraft<T>(draft:AttachmentDraft|undefined,write:(edit?:AttachmentEdit)=>Promise<T>,options:RequestOptions={}):Promise<T>{
  if(!draft)return write()
  validateAttachmentUploads(draft.files)
  const add:string[]=[]
  try{
    for(const file of draft.files)add.push(await stageAttachment(file,options))
    return await write({keep:[...draft.keep],add:[...add]})
  }finally{
    for(const token of add)try{await discardAttachment(token,{...options,signal:undefined})}catch{/* bounded staging expires on disconnect */}
  }
}
