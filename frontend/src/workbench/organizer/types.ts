export interface TemplateCard {id:string; name:string; meta:string; steps:string[]}
export interface TemplatesModel {saved:TemplateCard[]; builtins:TemplateCard[]}
export interface NotesModel {types: [string,string][]; selected:string; query:string; labels:{categories:string;create:string}}
export interface NoteCard {id:string; title:string; type:string; tags:string; text:string; url:string; taskId?:string}
export interface NoteResultsModel {notes:NoteCard[]; empty:string}
export interface ReminderRow {id:string; title:string; taskId:string; detail:string; readAttribute?:'alert'|'reminder'; sendIndex?:number}
export interface RemindersModel {rows:ReminderRow[]; note:string; empty:string; grouped:boolean}
type Options = [id:string, name:string][]
export type OrganizerDialog =
  | { kind:'template'; editing:boolean; lists:Options; projects:Options; priorities:Options;
      value:{ name:string; title:string; list:string; projectId:string; priority:string; dueAfter:number|null; tags:string; notes:string; steps:string } }
  | { kind:'note'; editing:boolean; categories:Options; value:{ title:string; type:string; tags:string; url:string; text:string } }
  | { kind:'categories'; rows:{id:string;name:string;count:number}[] }
  | { kind:'category'; name:string; count:number; remove:boolean }
