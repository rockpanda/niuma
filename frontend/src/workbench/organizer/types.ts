export interface TemplateCard {id:string; name:string; meta:string; steps:string[]}
export interface TemplatesModel {saved:TemplateCard[]; builtins:TemplateCard[]}
export interface NotesModel {types: [string,string][]; selected:string; query:string}
export interface NoteCard {id:string; title:string; type:string; tags:string; text:string; url:string; taskId?:string}
export interface NoteResultsModel {notes:NoteCard[]; empty:string}
export interface ReminderRow {id:string; title:string; taskId:string; detail:string; readAttribute?:'alert'|'reminder'; sendIndex?:number}
export interface RemindersModel {rows:ReminderRow[]; note:string; empty:string; grouped:boolean}
