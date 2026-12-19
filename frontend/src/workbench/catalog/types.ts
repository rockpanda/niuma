export type Pair = [string,string]
export interface Heading { title:string; summary?:string; glyph?:string; tone?:string }
interface Project { id:string; name:string; status:string; statusLabel:string; owner?:string; startDate?:string; dueDate?:string; summary?:string }
export interface Progress { done:number; total:number; percent:number }
export interface ProjectsModel { kind:'projects'; heading:Heading; filter:string; statuses:Pair[]; items:(Project & {progress:Progress; late:number; nextDate?:string; nextLabel?:string})[]; hasProjects:boolean; unassigned:number }
export interface ProjectModel { kind:'project'; heading:Heading; item:Project; progress:Progress; showingAll:boolean; archived:{id:string;name:string}[] }
export interface ListRow { id:string; name:string; color:string; deleted:boolean; date:string; open:number; done:number; controls:[string,string][] }
export interface ListsModel { kind:'lists'; heading:Heading; activeTab:string; tabs:Pair[]; layout:'cards'|'list'; rows:ListRow[] }
export interface BoardToolbarModel { kind:'board-toolbar'; heading:Heading; project:string; list:string; projects:Pair[]; lists:Pair[]; selectedProjectId:string; canMatch:boolean; notice:string; canAi:boolean; lane:string; lanes:{id:string;label:string;count:number}[] }
export interface ProjectFormModel { kind:'project-form'; item?: Omit<Project,'statusLabel'> & {aliases?:string}; statuses:Pair[] }
export type CatalogModel=ProjectsModel|ProjectModel|ListsModel|BoardToolbarModel|ProjectFormModel
